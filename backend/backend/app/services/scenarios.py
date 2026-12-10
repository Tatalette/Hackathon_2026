"""Scénarios de catastrophe naturelle : ouvrages perdus, conséquences réseau, accès des équipes.

Chaîne : paramètres -> ouvrages perdus (tempête via le module météo, incendie, inondation)
-> analyse N-1 sur le réseau à cette date (consignations prévues comprises)
-> secours des postes coupés -> temps d'accès des équipes -> enregistrement dans simulation.db.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from ...core.alerts import construire_alertes
from ...core.catastrophe import TYPES, OuvragePerdu, lignes_incendie, ouvrages_tempete, postes_inondation
from ...core.meteo import RAYON_TERRE_KM, expositions
from ...core.meteo_scenario import ScenarioOrage
from ...core.models import Element, en_dict
from ...core.n1 import analyse_n1
from ...data.simulation_repo import SimulationRepository
from ..errors import ErreurApi
from .circulation import ServiceCirculation
from .meteo import ServiceMeteo
from .reseau import ServiceReseau


@dataclass
class ParametresScenario:
    type: str
    centre: tuple[float, float]
    lieu: str
    date_heure: datetime
    rayon_km: float
    intensite: float | None = None      # rafales max (km/h) pour une tempête
    cap_deg: float = 40.0               # direction de déplacement de la tempête
    vitesse_kmh: float = 25.0
    duree_h: int = 12
    mode_meteo: str = "simule"          # simule | reel (prévisions Open-Meteo, tempête uniquement)
    nom: str = ""
    auteur: str = ""


class ServiceScenarios:
    def __init__(self, reseau: ServiceReseau, meteo: ServiceMeteo, depot: SimulationRepository,
                 circulation: ServiceCirculation, cfg: dict[str, Any]):
        self.reseau = reseau
        self.meteo = meteo
        self.depot = depot
        self.circulation = circulation
        self.cfg = cfg["simulation"]

    # --- Lieux ---------------------------------------------------------------------------
    def resoudre_lieu(self, lieu: str) -> tuple[float, float]:
        """Nom de zone de la configuration (ville), identifiant de poste, ou « lat,lon »."""
        zones = {k.lower(): tuple(v) for k, v in self.cfg["zones"].items()}
        if lieu.lower() in zones:
            return zones[lieu.lower()]
        poste = self.reseau.repo.reseau.postes.get(lieu)
        if poste and poste.lat is not None:
            return poste.lat, poste.lon
        try:
            lat, lon = (float(x) for x in lieu.split(","))
            return lat, lon
        except ValueError:
            raise ErreurApi("LIEU_INCONNU", f"Lieu inconnu : {lieu}",
                            details={"zones": sorted(self.cfg["zones"])}) from None

    # --- Ouvrages perdus -----------------------------------------------------------------
    def _orage(self, p: ParametresScenario) -> ScenarioOrage:
        """Orage centré sur le lieu à mi-parcours : il arrive par l'arrière de son cap et le traverse."""
        demi = p.vitesse_kmh * p.duree_h / 2
        km_lat = RAYON_TERRE_KM * math.pi / 180
        lat0 = p.centre[0] - demi * math.cos(math.radians(p.cap_deg)) / km_lat
        lon0 = p.centre[1] - demi * math.sin(math.radians(p.cap_deg)) / (km_lat * math.cos(math.radians(p.centre[0])))
        fond = dict(self.meteo.cfg_meteo.get("scenario", {}))
        return ScenarioOrage(depart=p.date_heure - timedelta(hours=p.duree_h // 2), duree_h=p.duree_h,
                             lat_depart=lat0, lon_depart=lon0, cap_deg=p.cap_deg, vitesse_kmh=p.vitesse_kmh,
                             rayon_km=p.rayon_km,
                             rafale_max_kmh=p.intensite or self.cfg["defauts"]["tempete"]["intensite"],
                             cape_max_jkg=float(fond.get("cape_max_jkg", 2500)),
                             vent_fond_kmh=float(fond.get("vent_fond_kmh", 25)),
                             direction_vent_fond_deg=float(fond.get("direction_vent_fond_deg", 220)))

    def ouvrages_perdus(self, p: ParametresScenario) -> tuple[list[OuvragePerdu], list[dict[str, Any]]]:
        """Ouvrages perdus et, pour une tempête, la trajectoire de son centre (pour la carte)."""
        reseau = self.reseau.repo.reseau
        if p.type == "incendie":
            return lignes_incendie(reseau, p.centre, p.rayon_km), []
        if p.type == "inondation":
            return postes_inondation(reseau, p.centre, p.rayon_km), []
        lats, lons = self.meteo.axes
        if p.mode_meteo == "reel":
            grille, trajectoire = self.meteo.grille("prevision"), []
        else:
            orage = self._orage(p)
            grille = orage.generer(lats, lons)
            trajectoire = [{"instant": t.isoformat(), "lat": round(c[0], 4), "lon": round(c[1], 4)}
                           for h, t in enumerate(grille.instants) for c in [orage.centre(h)]]
        postes_geo, lignes_geo = self.meteo._geometrie_reseau()
        expo = expositions(grille, self.meteo.seuils, postes_geo, lignes_geo,
                           float(self.meteo.cfg_meteo.get("pas_echantillonnage_ligne_km", 2.0)))
        return ouvrages_tempete(expo, self.cfg.get("niveau_perte_tempete", "critique")), trajectoire

    # --- Scénario complet ----------------------------------------------------------------
    def _indisponibles_prevus(self, date: datetime) -> list[Element]:
        """Consignations connues à cette date (données 2025 / 2027 et manuelles) ; aucune hors plage."""
        try:
            return self.reseau.etat(date)[1]
        except ErreurApi:
            return []

    def simuler(self, p: ParametresScenario) -> dict[str, Any]:
        if p.type not in TYPES:
            raise ErreurApi("TYPE_INCONNU", f"Type de catastrophe inconnu : {p.type}", details={"types": TYPES})
        date = p.date_heure.replace(minute=0, second=0, microsecond=0, tzinfo=None)
        perdus, trajectoire = self.ouvrages_perdus(p)
        deja = self._indisponibles_prevus(date)
        ids_deja = {e.id for e in deja}
        elements = [*deja, *(o.element for o in perdus if o.element.id not in ids_deja)]

        secours = self.reseau.secours
        mw = lambda postes: secours.mw(secours.evaluer_postes(postes, date))  # noqa: E731
        reseau = self.reseau.repo.reseau
        avant = analyse_n1(reseau, deja, mw, avec_chemins=False)
        apres = analyse_n1(reseau, elements, mw, avec_chemins=False)
        alertes = construire_alertes(apres, date, secours, self.reseau._contraintes, avant)
        coupes = [c for c in apres.postes_non_alimentes if c not in avant.postes_non_alimentes]
        sec_coupes = secours.evaluer_postes(coupes, date)

        trajets = []
        for poste in coupes:
            pos = reseau.postes[poste]
            if pos.lat is not None:
                trajets.append(self.circulation.trajet(poste, (pos.lat, pos.lon), p.centre, p.rayon_km).to_dict())
        resume = {
            "nb_ouvrages_perdus": len(perdus),
            "nb_consignations_prevues": len(deja),
            "postes_coupes": coupes,
            "nb_postes_coupes": len(coupes),
            "mw_coupes": secours.mw(sec_coupes),
            "deficit_mw": round(sum(s.deficit_mw or 0 for s in sec_coupes), 2),
            "postes_sans_secours": [s.id for s in sec_coupes if s.secours.value in ("nul", "inconnu")],
            "nb_alertes_critiques_apres": sum(a.niveau == "critique" for a in alertes),
            "acces_max_min": max((t["duree_min"] for t in trajets), default=0),
        }
        analyse = {"secours": en_dict(sec_coupes), "alertes": en_dict(alertes[:15]),
                   "postes_non_alimentes": apres.postes_non_alimentes,
                   "zone": {"centre": {"lat": p.centre[0], "lon": p.centre[1]}, "rayon_km": p.rayon_km},
                   "trajectoire": trajectoire}
        libelle = {"tempete": "Tempête", "incendie": "Incendie", "inondation": "Inondation"}[p.type]
        nom = p.nom or f"{libelle} – {p.lieu} – {date:%d/%m/%Y %Hh}"
        sid = self.depot.enregistrer_scenario(
            {"nom": nom, "type": p.type, "date_heure": date.isoformat(), "centre_lat": p.centre[0],
             "centre_lon": p.centre[1], "rayon_km": p.rayon_km, "intensite": p.intensite,
             "mode_meteo": p.mode_meteo if p.type == "tempete" else "simule", "auteur": p.auteur},
            [{"element_type": o.element.type.value, "element_id": o.element.id, "raison": o.raison,
              "valeur": o.valeur} for o in perdus],
            resume, analyse, trajets)
        return self.lire(sid)

    def lire(self, sid: int) -> dict[str, Any]:
        s = self.depot.lire_scenario(sid)
        if s is None:
            raise ErreurApi("SCENARIO_INTROUVABLE", f"Scénario {sid} introuvable", 404)
        return s

    def lister(self) -> list[dict[str, Any]]:
        return self.depot.lister_scenarios()
