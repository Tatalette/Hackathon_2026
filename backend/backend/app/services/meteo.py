"""Service météo : météo Open-Meteo (ou scénario fictif) → exposition du réseau → conséquences → JSON.

La météo Open-Meteo est conservée dans la base météo (``data/meteo.db``) de m-3 à j+5 : une tâche
de fond rafraîchit chaque heure la période d'hier à j+5 (les prévisions évoluent) et complète, une
fois pour toutes, les jours passés manquants. Si Open-Meteo ne répond pas, la base est servie telle
quelle.

Les prévisions analysées portent sur les jours qui viennent, hors des années couvertes par les données
réseau (2025, 2027). Le réseau analysé est donc le réseau COMPLET, moins les consignations que
l'utilisateur simule. La consommation est celle de la même semaine ISO (matrice des coachs) ×
profil horaire.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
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
from ...data.db import connecter
from ...data.meteo_open_meteo import ClientOpenMeteo, MeteoIndisponible, tranches
from ...data.meteo_repo import MeteoRepository
from ..errors import ErreurApi
from .surcharges import ServiceSurcharges

SOURCES = ("prevision", "scenario")
GRAVITES = ("coupure", "surcharge", "aucune")
LIBELLES = {"vent_violent": "Vent violent", "orage": "Orage"}
FENETRE_MAX = timedelta(days=8)          # plus longue période servie en une fois par /meteo/grille
PAUSE_APRES_ECHEC = timedelta(minutes=5)  # Open-Meteo en panne : pas de nouvel essai avant ce délai

journal = logging.getLogger(__name__)


@dataclass
class AlerteMeteo:
    exposition: Exposition
    consequences: Consequences | None
    dans_h: float
    conso_poste_touche_mw: float = 0.0   # consommation du poste exposé lui-même (0 pour une ligne)


class ServiceMeteo:
    def __init__(self, surcharges: ServiceSurcharges, cfg: dict[str, Any], client: ClientOpenMeteo | None = None,
                 horloge: Callable[[], datetime] = datetime.now, depot: MeteoRepository | None = None):
        self.surcharges = surcharges
        self.reseau = surcharges.reseau
        self.cfg_meteo = cfg.get("meteo") or {}
        self.client = client or ClientOpenMeteo(self.cfg_meteo)
        base = chemin(cfg.get("paths", {}).get("database_meteo", "data/meteo.db"))
        self.depot = depot or MeteoRepository(lambda: connecter(base))
        self.horloge = horloge
        self._maj = threading.Lock()
        self._dernier_echec: datetime | None = None
        self._arret = threading.Event()
        self._fond: threading.Thread | None = None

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

    # --- Base météo : m-3 → j+5 ------------------------------------------------------------
    @property
    def jours_passes(self) -> int:
        return int(self.cfg_meteo.get("jours_passes", 92))

    @property
    def jours_prevus(self) -> int:
        """Jours de prévision, aujourd'hui compris (6 : jusqu'à j+5)."""
        return int(self.cfg_meteo.get("forecast_days", 6))

    def _bornes_jours(self) -> tuple[date, date]:
        aujourd_hui = self.maintenant().date()
        return aujourd_hui - timedelta(days=self.jours_passes), aujourd_hui + timedelta(days=self.jours_prevus - 1)

    def mettre_a_jour_recent(self) -> None:
        """Réécrit d'hier à j+5 : hier s'achève en analyse, les prévisions évoluent."""
        lats, lons = self.axes
        aujourd_hui = self.maintenant().date()
        debut, fin = aujourd_hui - timedelta(days=1), self._bornes_jours()[1]
        self._telecharger(debut, fin, "recent", lats, lons)

    def _telecharger(self, debut: date, fin: date, nature: str, lats: np.ndarray, lons: np.ndarray) -> None:
        points = len(lats) * len(lons)
        modele = getattr(self.client, "modele", "open-meteo")
        try:
            g = self.client.periode(lats, lons, debut, fin)
        except MeteoIndisponible as exc:
            self.depot.journaliser(debut, fin, nature, points, 0, modele, "erreur", str(exc), self.horloge())
            raise
        n = self.depot.ecrire(g)
        self.depot.journaliser(debut, fin, nature, points, n, g.modele, "ok", "", self.horloge())

    def completer_historique(self) -> int:
        """Télécharge les jours passés manquants (m-3 → avant-hier), par tranches de 14 jours, puis
        supprime les jours plus anciens que m-3. Renvoie le nombre de tranches téléchargées."""
        lats, lons = self.axes
        premier, _ = self._bornes_jours()
        dernier = self.maintenant().date() - timedelta(days=2)
        attendu = 23 * len(lats) * len(lons)   # 23 h : jour du passage à l'heure d'été
        comptes = self.depot.heures_par_jour(premier, dernier)
        jours = [premier + timedelta(days=k) for k in range((dernier - premier).days + 1)]
        manquants = [d for d in jours if comptes.get(d, 0) < attendu]
        n = 0
        if manquants:
            for debut, fin in tranches(min(manquants), max(manquants)):
                if self._arret.is_set():
                    break
                if any(debut <= d <= fin for d in manquants):
                    self._telecharger(debut, fin, "historique", lats, lons)
                    n += 1
        self.depot.purger(datetime.combine(premier, time()))
        return n

    def assurer_a_jour(self) -> None:
        """Met à jour d'hier à j+5 si la dernière mise à jour date de plus de ``rafraichissement_min``.

        Open-Meteo injoignable : la base est servie telle quelle si elle couvre l'heure en cours ;
        sinon ``MeteoIndisponible``.
        """
        with self._maj:
            maintenant = self.horloge()
            periode = timedelta(minutes=float(self.cfg_meteo.get("rafraichissement_min", 60)))
            derniere = self.depot.derniere_maj("recent")
            if derniere and maintenant - derniere["run_at"] < periode - timedelta(minutes=1):
                return
            plage = self.depot.plage()
            couvre = plage is not None and plage[1] >= self.maintenant()
            if couvre and self._dernier_echec and maintenant - self._dernier_echec < PAUSE_APRES_ECHEC:
                return
            try:
                self.mettre_a_jour_recent()
                self._dernier_echec = None
            except MeteoIndisponible:
                self._dernier_echec = maintenant
                if not couvre:
                    raise
                journal.warning("Open-Meteo injoignable : météo servie depuis la base")

    def demarrer(self) -> None:
        """Tâche de fond : mise à jour horaire et complément de l'historique (lancée avec l'API)."""
        if self._fond is not None:
            return
        self._arret.clear()

        def boucle() -> None:
            while not self._arret.is_set():
                try:
                    self.assurer_a_jour()
                    self.completer_historique()
                except Exception as exc:  # noqa: BLE001 - la tâche de fond ne doit jamais s'arrêter
                    journal.warning("Mise à jour météo interrompue : %s", exc)
                self._arret.wait(float(self.cfg_meteo.get("rafraichissement_min", 60)) * 60)

        self._fond = threading.Thread(target=boucle, name="meteo-maj", daemon=True)
        self._fond.start()

    def arreter(self) -> None:
        self._arret.set()
        self._fond = None

    def grille_periode(self, debut: datetime, fin: datetime) -> GrilleMeteo:
        """Heures Open-Meteo enregistrées entre ``debut`` et ``fin`` (incluses)."""
        try:
            self.assurer_a_jour()
        except MeteoIndisponible as exc:
            raise ErreurApi("METEO_INDISPONIBLE", str(exc), 503) from exc
        lats, lons = self.axes
        g = self.depot.lire(debut, fin, lats, lons, getattr(self.client, "modele", "open-meteo"))
        if g is None:
            raise ErreurApi("METEO_ABSENTE", f"aucune donnée météo du {debut:%d/%m/%Y %H:%M} au "
                            f"{fin:%d/%m/%Y %H:%M}", 404, details={"plage": self.plage_dict()})
        return g

    def plage_dict(self) -> dict[str, Any]:
        """Période couverte par la base météo, et date de la dernière mise à jour."""
        try:
            self.assurer_a_jour()
        except MeteoIndisponible as exc:
            raise ErreurApi("METEO_INDISPONIBLE", str(exc), 503) from exc
        plage = self.depot.plage()
        derniere = self.depot.derniere_maj("recent")
        return {
            "debut": plage[0].isoformat() if plage else None,
            "fin": plage[1].isoformat() if plage else None,
            "maintenant": self.maintenant().isoformat(),
            "modele": derniere["modele"] if derniere else getattr(self.client, "modele", "open-meteo"),
            "mis_a_jour_le": derniere["run_at"].isoformat(timespec="seconds") if derniere else None,
        }

    def grille(self, source: str) -> GrilleMeteo:
        """Grille analysée (alertes, impact, scénarios) : les ``horizon_analyse_jours`` jours à venir,
        depuis aujourd'hui 0 h, ou le scénario fictif."""
        if source not in SOURCES:
            raise ErreurApi("SOURCE_METEO_INCONNUE", f"source inconnue : {source} (attendu : {', '.join(SOURCES)})")
        lats, lons = self.axes
        if source == "scenario":
            sc = dict(self.cfg_meteo["scenario"])
            depart = self.maintenant() + timedelta(hours=int(sc.pop("decalage_depart_h", 0)))
            return ScenarioOrage(depart=depart, **sc).generer(lats, lons)
        debut = datetime.combine(self.maintenant().date(), time())
        jours = int(self.cfg_meteo.get("horizon_analyse_jours", 3))
        return self.grille_periode(debut, debut + timedelta(days=jours) - timedelta(hours=1))

    def grille_dict(self, source: str, variables: list[str] | None = None, pas_h: int = 1,
                    debut: datetime | None = None, fin: datetime | None = None) -> dict[str, Any]:
        """Grille pour l'affichage 2D/3D : ``valeurs[variable][instant][lat][lon]``.

        Prévision : de ``debut`` à ``fin`` (au plus 8 jours) dans la base météo (m-3 → j+5) ; par défaut
        d'aujourd'hui 0 h à j+5. Le scénario fictif est toujours servi en entier.
        """
        variables = variables or list(VARIABLES)
        inconnues = sorted(set(variables) - set(VARIABLES))
        if inconnues:
            raise ErreurApi("VARIABLE_INCONNUE", f"variables inconnues : {inconnues}", details={"connues": VARIABLES})
        if source == "prevision":
            debut = debut or datetime.combine(self.maintenant().date(), time())
            fin = fin or datetime.combine(self._bornes_jours()[1], time(23))
            if fin < debut or fin - debut > FENETRE_MAX:
                raise ErreurApi("FENETRE_INVALIDE", "la période demandée doit aller de debut à fin, "
                                f"sur {FENETRE_MAX.days} jours au plus")
            g = self.grille_periode(debut.replace(tzinfo=None), fin.replace(tzinfo=None))
        else:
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
