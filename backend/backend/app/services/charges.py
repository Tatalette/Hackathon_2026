"""Charge des lignes HTB à une date-heure, sur le réseau réel ou le réseau du mode simulation.

Transits recalculés par flux DC avec les lignes hors service du moment (séries, événements,
consignations) ; une ligne critique est déclenchée et les transits sont recalculés sans elle, en
cascade (``core/cascade.py``). Paramètres électriques FICTIFS (``paths.line_params``).

Réseau simulé : une ligne forcée (``hors_service`` vrai ou faux) garde cet état, une ligne non
forcée suit l'état réel du moment ; une ligne ajoutée prend la réactance et la capacité médianes.
Un poste ajouté n'a pas de consommation connue.
"""

from __future__ import annotations

from datetime import datetime
from statistics import median
from typing import Any

from ...core.cascade import cascade_surcharges
from ...core.flux_dc import LigneElectrique, ParametresManquants
from ...core.models import TypeElement
from ..errors import ErreurApi
from .surcharges import ServiceSurcharges


class ServiceCharges:
    def __init__(self, surcharges: ServiceSurcharges, cfg: dict[str, Any]):
        self.surcharges = surcharges
        self.degrade_debut = float((cfg.get("charges") or {}).get("degrade_debut", 0.5))
        self.critique = float(surcharges.reglages["thresholds"]["critique"])

    def _lignes_reelles(self) -> list[LigneElectrique]:
        try:
            return self.surcharges.lignes
        except (FileNotFoundError, ParametresManquants) as e:
            raise ErreurApi("PARAMETRES_LIGNES_ABSENTS", str(e), 503) from e

    def calculer(self, date: datetime, simule: dict[str, Any] | None = None) -> dict[str, Any]:
        """Charge de chaque ligne en service, déclenchements et postes coupés par la cascade."""
        reseau = self.surcharges.reseau
        date = reseau.arrondir(date)
        _, indisponibles = reseau.etat(date)
        lignes_hs = reseau.repo.reseau.lignes_hors_service(indisponibles)
        sans_transfo = {e.id for e in indisponibles if e.type is TypeElement.DISJONCTEUR_TRANSFO}
        jeux_hs = {e.id for e in indisponibles if e.type is TypeElement.JEU_DE_BARRES}
        reelles = self._lignes_reelles()
        charges = self.surcharges.charges(date, sans_transfo)
        if simule is None:
            postes, lignes, sources = self.surcharges.postes, reelles, self.surcharges.sources
            en_service = [lg.id for lg in reelles if lg.id not in lignes_hs]
        else:
            postes, lignes, en_service, sources = self._reseau_simule(simule, reelles, lignes_hs, jeux_hs)
            charges = {p: c for p, c in charges.items() if p in set(postes)}
        res = cascade_surcharges(postes, lignes, en_service, charges, sources, self.critique)
        return {
            "datetime": date.isoformat(),
            "seuils": {"degrade_debut": self.degrade_debut, "critique": self.critique},
            "lignes": [{"id": c.id, "transit_mw": round(c.transit_mw, 2), "capacite_mw": c.capacite_mw,
                        "taux": round(c.taux, 4), "declenchee": c.declenchee} for c in res.lignes.values()],
            "declenchements": list(res.declenchements),
            "postes_coupes": list(res.postes_coupes),
        }

    def _reseau_simule(self, simule: dict[str, Any], reelles: list[LigneElectrique], lignes_hs: set[str],
                       jeux_hs: set[str]) -> tuple[list[str], list[LigneElectrique], list[str], dict[str, float]]:
        params = {lg.id: lg for lg in reelles}
        reactance = median(lg.reactance_pu for lg in reelles) if reelles else 0.05
        capacite = median(lg.capacite_mw for lg in reelles) if reelles else 50.0
        postes = [p["id"] for p in simule["postes"]]
        connus = set(postes)
        lignes, en_service = [], []
        for lg in simule["lignes"]:
            if lg["poste_a"] not in connus or lg["poste_b"] not in connus:
                continue
            reelle = params.get(lg["id"])
            lignes.append(LigneElectrique(lg["id"], lg["poste_a"], lg["poste_b"],
                                          reelle.reactance_pu if reelle else reactance,
                                          reelle.capacite_mw if reelle else capacite))
            forcee = lg.get("hors_service")
            if forcee is None:
                hors_service = lg["id"] in lignes_hs or lg["poste_a"] in jeux_hs or lg["poste_b"] in jeux_hs
            else:
                hors_service = forcee
            if not hors_service:
                en_service.append(lg["id"])
        parts = self.surcharges.sources
        sources = {p["id"]: parts.get(p["id"], 1.0) for p in simule["postes"] if p.get("is_source")}
        return postes, lignes, en_service, sources
