"""Service météo : prévisions (ou scénario fictif) → exposition du réseau → conséquences → JSON.

Les prévisions portent sur les jours qui viennent, hors des années couvertes par les données
réseau (2025, 2027). Le réseau analysé est donc le réseau COMPLET, moins les consignations que
l'utilisateur simule. La consommation est celle de la même semaine ISO (matrice des coachs) ×
profil horaire.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import cached_property
from typing import Any

import numpy as np

from ...config import chemin
from ...core.meteo import (
    NIVEAUX,
    UNITES,
    VARIABLES,
    Exposition,
    GrilleMeteo,
    SeuilsMeteo,
    expositions,
    grille_reguliere,
    suivre_cellules,
)
from ...core.meteo_impact import Consequences, consequences_perte
from ...core.meteo_scenario import ScenarioOrage
from ...core.models import Element, TypeElement
from ...data.meteo_open_meteo import ClientOpenMeteo, MeteoIndisponible
from ..errors import ErreurApi
from .surcharges import ServiceSurcharges

SOURCES = ("prevision", "scenario")
GRAVITES = ("coupure", "surcharge", "aucune")
LIBELLES = {"vent_violent": "Vent violent", "orage": "Orage"}


@dataclass
class AlerteMeteo:
    exposition: Exposition
    consequences: Consequences | None
    dans_h: float
    conso_poste_touche_mw: float = 0.0   # consommation du poste exposé lui-même (0 pour une ligne)


class ServiceMeteo:
    def __init__(self, surcharges: ServiceSurcharges, cfg: dict[str, Any], client: ClientOpenMeteo | None = None,
                 horloge: Callable[[], datetime] = datetime.now):
        self.surcharges = surcharges
        self.reseau = surcharges.reseau
        self.cfg_meteo = cfg.get("meteo") or {}
        self.client = client or ClientOpenMeteo(self.cfg_meteo, chemin(self.cfg_meteo.get("cache_dir",
                                                                                           "data/meteo_cache")))
        self.horloge = horloge

    # --- Grille -------------------------------------------------------------------------
    @cached_property
    def axes(self) -> tuple[np.ndarray, np.ndarray]:
        g = self.cfg_meteo["grille"]
        return grille_reguliere(g["lat_min"], g["lat_max"], g["lon_min"], g["lon_max"], g["pas_deg"])

    @cached_property
    def seuils(self) -> SeuilsMeteo:
        return SeuilsMeteo.depuis_config(self.cfg_meteo["seuils"])

    def maintenant(self) -> datetime:
        return self.horloge().replace(minute=0, second=0, microsecond=0, tzinfo=None)

    def grille(self, source: str) -> GrilleMeteo:
        if source not in SOURCES:
            raise ErreurApi("SOURCE_METEO_INCONNUE", f"source inconnue : {source} (attendu : {', '.join(SOURCES)})")
        lats, lons = self.axes
        if source == "scenario":
            sc = dict(self.cfg_meteo["scenario"])
            depart = self.maintenant() + timedelta(hours=int(sc.pop("decalage_depart_h", 0)))
            return ScenarioOrage(depart=depart, **sc).generer(lats, lons)
        try:
            return self.client.previsions(lats, lons)
        except MeteoIndisponible as exc:
            raise ErreurApi("METEO_INDISPONIBLE", str(exc), 503) from exc

    def grille_dict(self, source: str, variables: list[str] | None = None, pas_h: int = 1) -> dict[str, Any]:
        """Grille pour l'affichage 2D/3D : ``valeurs[variable][instant][lat][lon]``."""
        variables = variables or list(VARIABLES)
        inconnues = sorted(set(variables) - set(VARIABLES))
        if inconnues:
            raise ErreurApi("VARIABLE_INCONNUE", f"variables inconnues : {inconnues}", details={"connues": VARIABLES})
        g = self.grille(source)
        sel = slice(None, None, max(1, pas_h))
        return {
            "source": g.source, "modele": g.modele, "genere_le": self.maintenant().isoformat(),
            "instants": [t.isoformat() for t in g.instants[sel]],
            "lats": g.lats.tolist(), "lons": g.lons.tolist(),
            "unites": {v: UNITES[v] for v in variables},
            "valeurs": {v: np.round(np.nan_to_num(g.champs[v][sel]), 1).tolist() for v in variables},
        }

    def trajectoires_geojson(self, source: str) -> dict[str, Any]:
        """Déplacement des cellules d'orage et de vent violent (LineString, ou Point si une seule heure)."""
        g = self.grille(source)
        features = []
        for tr in suivre_cellules(g, self.seuils, float(self.cfg_meteo["suivi_cellules"]["distance_max_km"])):
            vitesse, cap = tr.vitesse_et_cap()
            coords = [[p["lon"], p["lat"]] for p in tr.points]
            geom = {"type": "LineString", "coordinates": coords} if len(coords) > 1 else \
                {"type": "Point", "coordinates": coords[0]}
            features.append({"type": "Feature", "geometry": geom, "properties": {
                "id": tr.id, "phenomene": tr.phenomene, "debut": tr.debut.isoformat(), "fin": tr.fin.isoformat(),
                "vitesse_kmh": None if vitesse is None else round(vitesse, 1),
                "cap_deg": None if cap is None else round(cap),
                "rafale_max_kmh": max(p["rafale_max_kmh"] for p in tr.points),
                "points": [{**p, "instant": p["instant"].isoformat()} for p in tr.points]}})
        return {"type": "FeatureCollection", "features": features}

    # --- Alertes ------------------------------------------------------------------------
    def _geometrie_reseau(self) -> tuple[dict[str, tuple[float, float]], dict[str, tuple]]:
        reseau = self.reseau.repo.reseau
        postes = {p.id: (p.lat, p.lon) for p in reseau.postes.values() if p.lat is not None and p.lon is not None}
        lignes = {lg.id: (postes[lg.poste_a], postes[lg.poste_b]) for lg in reseau.lignes.values()
                  if lg.poste_a in postes and lg.poste_b in postes}
        return postes, lignes

    def _lignes_perdues(self, e: Exposition) -> set[str]:
        """Une ligne touchée tombe ; un poste touché perd son jeu de barres (toutes ses lignes)."""
        if e.element_type == "ligne":
            return {e.element_id}
        return set(self.reseau.repo.reseau.lignes_du_poste(e.element_id))

    def alertes(self, source: str, consignations: list[Element] = (), niveau_min: str | None = None) -> dict[str, Any]:
        consignations = list(consignations)
        self.reseau.verifier_elements(consignations)
        niveau_min = niveau_min or self.cfg_meteo.get("consequences_niveau_min", "vigilance")
        if niveau_min not in NIVEAUX:
            raise ErreurApi("NIVEAU_INCONNU", f"niveau inconnu : {niveau_min} (attendu : {', '.join(NIVEAUX)})")
        g = self.grille(source)
        postes_geo, lignes_geo = self._geometrie_reseau()
        expo = [e for e in expositions(g, self.seuils, postes_geo, lignes_geo,
                                       float(self.cfg_meteo.get("pas_echantillonnage_ligne_km", 2.0)))
                if NIVEAUX.index(e.niveau) >= NIVEAUX.index(niveau_min)]

        reseau = self.reseau.repo.reseau
        hs = reseau.lignes_hors_service(consignations)
        sans_transfo = {e.id for e in consignations if e.type is TypeElement.DISJONCTEUR_TRANSFO}
        seuils_surcharge = self.surcharges.reglages["thresholds"]
        cache: dict[tuple, Consequences] = {}

        def consequences(instant: datetime, perte: set[str], exclure: frozenset[str] = frozenset()) -> Consequences:
            cle = (instant, frozenset(perte), exclure)
            if cle not in cache:
                cache[cle] = consequences_perte(self.surcharges.postes, self.surcharges.lignes, hs, perte,
                                                self.surcharges.charges(instant, sans_transfo),
                                                self.surcharges.sources, seuils_surcharge, exclure)
            return cache[cle]

        maintenant = self.maintenant()
        alertes = []
        for e in expo:
            # Poste touché : sa propre coupure va de soi, on mesure l'effet sur les AUTRES postes.
            propre = frozenset({e.element_id}) if e.element_type == "poste" else frozenset()
            conso_propre = sum(self.surcharges.charges(e.debut, sans_transfo).get(p, 0.0) for p in propre)
            alertes.append(AlerteMeteo(e, consequences(e.debut, self._lignes_perdues(e), propre),
                                       max(0.0, (e.debut - maintenant) / timedelta(hours=1)), conso_propre))
        # Critique d'abord, puis les expositions qui ont des conséquences, puis par heure d'arrivée.
        alertes.sort(key=lambda a: (-NIVEAUX.index(a.exposition.niveau), GRAVITES.index(a.consequences.gravite),
                                    a.exposition.debut, a.exposition.element_id))
        return {
            "source": g.source, "modele": g.modele, "maintenant": maintenant.isoformat(),
            "periode": {"debut": g.instants[0].isoformat(), "fin": g.instants[-1].isoformat()},
            "consignations": [e.to_dict() for e in consignations],
            "nb_critiques": sum(a.exposition.niveau == "critique" for a in alertes),
            "alertes": [self._alerte_dict(a) for a in alertes],
            "pertes_simultanees": self._pertes_simultanees(expo, consequences, g),
        }

    def _pertes_simultanees(self, expo: list[Exposition], consequences, g: GrilleMeteo) -> list[dict[str, Any]]:
        """Plusieurs ouvrages en exposition critique à la même heure : effet de leur perte conjointe,
        retenu seulement s'il dépasse la somme des effets des pertes prises une à une."""
        par_heure: dict[datetime, list[Exposition]] = {}
        for e in expo:
            if e.niveau != "critique":
                continue
            for t in g.instants:
                if e.debut <= t <= e.fin:
                    par_heure.setdefault(t, []).append(e)
        out: list[dict[str, Any]] = []
        for t in sorted(par_heure):
            elements = sorted({(e.element_type, e.element_id) for e in par_heure[t]})
            if len(elements) < 2:
                continue
            touches = frozenset(e.element_id for e in par_heure[t] if e.element_type == "poste")
            perte = set().union(*(self._lignes_perdues(e) for e in par_heure[t]))
            c = consequences(t, perte, touches)
            # Ne retenir que si la perte conjointe fait PLUS que les pertes prises une à une.
            seules = [consequences(t, self._lignes_perdues(e), touches) for e in par_heure[t]]
            deja_coupes = set().union(*(s.postes_coupes for s in seules))
            deja_surcharges = {x.ligne_id for s in seules for x in s.surcharges}
            if set(c.postes_coupes) <= deja_coupes and {x.ligne_id for x in c.surcharges} <= deja_surcharges:
                continue
            if out and out[-1]["elements"] == [list(x) for x in elements] and \
                    out[-1]["fin"] == (t - timedelta(hours=1)).isoformat():
                out[-1]["fin"] = t.isoformat()
                continue
            out.append({"debut": t.isoformat(), "fin": t.isoformat(), "elements": [list(x) for x in elements],
                        "consequences": _consequences_dict(c),
                        "message": f"Si ces {len(elements)} ouvrages tombent ensemble vers {t:%d/%m %Hh}, "
                                   f"la perte {c.resume()}."})
        return out

    @staticmethod
    def _alerte_dict(a: AlerteMeteo) -> dict[str, Any]:
        e, c = a.exposition, a.consequences
        quand = "en cours" if a.dans_h == 0 else f"dans {a.dans_h:.0f} h"
        nature = "la ligne" if e.element_type == "ligne" else "le poste"
        message = (f"{LIBELLES[e.phenomene]} ({e.niveau}) sur {nature} {e.element_id} {quand} "
                   f"(du {e.debut:%d/%m %Hh} au {e.fin:%d/%m %Hh}), rafales jusqu'à {e.rafale_max_kmh:.0f} km/h.")
        if e.element_type == "poste":
            message += f" Sa perte priverait d'alimentation sa propre consommation ({a.conso_poste_touche_mw:.0f} MW)"
            message += f" et {c.resume()}." if c and c.gravite != "aucune" else ", sans effet sur les autres postes."
        elif c:
            message += f" Sa perte {c.resume()}."
        return {
            "element_type": e.element_type, "element_id": e.element_id, "phenomene": e.phenomene,
            "niveau": e.niveau, "debut": e.debut.isoformat(), "fin": e.fin.isoformat(), "dans_h": round(a.dans_h, 1),
            "rafale_max_kmh": round(e.rafale_max_kmh, 1), "point_max": [round(e.point_max[0], 4),
                                                                        round(e.point_max[1], 4)],
            "conso_poste_touche_mw": round(a.conso_poste_touche_mw, 1),
            "consequences": _consequences_dict(c) if c else None, "message": message,
        }


def _consequences_dict(c: Consequences) -> dict[str, Any]:
    return {"gravite": c.gravite, "lignes_perdues": list(c.lignes_perdues), "postes_coupes": list(c.postes_coupes),
            "charge_coupee_mw": round(c.charge_coupee_mw, 1),
            "surcharges": [{"ligne_id": s.ligne_id, "transit_mw": round(s.flux_mw, 1), "capacite_mw": s.capacite_mw,
                            "taux_charge": round(s.taux, 3), "niveau": s.niveau} for s in c.surcharges]}
