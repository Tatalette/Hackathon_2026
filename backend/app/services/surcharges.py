"""Service d'alerte de surcharge : analyse d'une période puis envoi éventuel d'un mail.

Pour chaque heure de la période : état du réseau fourni par ``ServiceReseau`` (séries de
disponibilité, événements, consignations manuelles et simulées, jeux de barres) → consommations
(pointe hebdomadaire × profil horaire) → flux DC en N et N-1 → surcharges et coupures. Les
constats sont regroupés en alertes ; seules les alertes jamais envoyées partent par mail.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import cached_property
from pathlib import Path
from typing import Any

from ...config import chemin
from ...core.flux_dc import LigneElectrique, lignes_electriques
from ...core.models import Element, TypeElement, en_dict
from ...core.surcharges import AlerteSurcharge, agreger_alertes, analyser_instant
from ...data.parametres_lignes import charger_parametres_lignes
from ...notifications.mailer import ResultatEnvoi, construire_message, envoyer
from ..errors import ErreurApi
from .reseau import ServiceReseau

HORIZON_MAX_H = 24 * 31
DEFAUTS = {"thresholds": {"vigilance": 0.9, "critique": 1.0}, "check_n1": True, "only_new_risks": True,
           "default_horizon_h": 48, "step_h": 1}


@dataclass
class RapportSurcharges:
    debut: datetime
    fin: datetime
    nb_instants: int
    consignations: list[Element]
    alertes: list[AlerteSurcharge]
    nouvelles: list[AlerteSurcharge]
    envoi: ResultatEnvoi | None

    def en_dict(self) -> dict[str, Any]:
        nouvelles = {a.cle for a in self.nouvelles}

        def r(x: float | None, n: int = 1) -> float | None:
            return None if x is None else round(x, n)

        return {
            "debut": self.debut.isoformat(), "fin": self.fin.isoformat(), "nb_instants": self.nb_instants,
            "consignations": en_dict(self.consignations),
            "nb_critiques": sum(a.niveau == "critique" for a in self.alertes),
            "alertes": [{
                "cle": a.cle, "type": a.type, "niveau": a.niveau, "message": a.message,
                "ligne_concernee": a.ligne_concernee, "ligne_perdue": a.ligne_perdue,
                "debut": a.debut.isoformat(), "fin": a.fin.isoformat(),
                "taux_charge_max": r(a.taux_max, 3), "transit_max_mw": r(a.flux_max_mw),
                "capacite_mw": r(a.capacite_mw), "postes_coupes": list(a.postes_coupes),
                "charge_coupee_max_mw": round(a.charge_coupee_max_mw, 1),
                "lignes_indisponibles": sorted(a.indisponibles), "nouvelle": a.cle in nouvelles,
            } for a in self.alertes],
            "mail": {"mode": self.envoi.mode, "detail": self.envoi.detail} if self.envoi else None,
        }


class ServiceSurcharges:
    def __init__(self, reseau: ServiceReseau, cfg: dict[str, Any]):
        self.reseau = reseau
        self.cfg = cfg
        self.reglages = {**DEFAUTS, **(cfg.get("surcharges") or {})}

    # --- Données ------------------------------------------------------------------
    @cached_property
    def lignes(self) -> list[LigneElectrique]:
        params = charger_parametres_lignes(chemin(self.cfg["paths"]["line_params"]))
        return lignes_electriques(self.reseau.repo.reseau, params)

    @cached_property
    def postes(self) -> list[str]:
        return list(self.reseau.repo.reseau.postes)

    @cached_property
    def sources(self) -> dict[str, float]:
        """Postes sources (network.source_stations) et parts de production (flux.source_shares)."""
        parts = (self.cfg.get("flux") or {}).get("source_shares") or {}
        return {s: float(parts.get(s, 1.0)) for s in self.cfg["network"]["source_stations"]}

    def charges(self, date: datetime, postes_sans_transfo: set[str]) -> dict[str, float]:
        """Pointe de la semaine × facteur horaire ; 0 pour un poste dont le transformateur est consigné."""
        profil = (self.cfg.get("flux") or {}).get("hourly_profile") or [1.0] * 24
        out = {}
        for p in self.postes:
            conso = self.reseau.secours.conso_semaine(p, date)
            if conso is not None and p not in postes_sans_transfo:
                out[p] = conso * profil[date.hour]
        return out

    # --- Analyse ------------------------------------------------------------------
    def analyser_periode(self, debut: datetime, horizon_h: int,
                         consignations: list[Element]) -> tuple[list[AlerteSurcharge], int]:
        if not 0 <= horizon_h <= HORIZON_MAX_H:
            raise ErreurApi("HORIZON_INVALIDE", f"horizon entre 0 et {HORIZON_MAX_H} h", 422)
        pas = timedelta(hours=int(self.reglages["step_h"]))
        seuils = self.reglages["thresholds"]
        reseau = self.reseau.repo.reseau
        analyses = []
        t = self.reseau.arrondir(debut)
        while t <= debut + timedelta(hours=horizon_h):
            _, indisponibles = self.reseau.etat(t, consignations)
            sans_transfo = {e.id for e in indisponibles if e.type is TypeElement.DISJONCTEUR_TRANSFO}
            analyses.append(analyser_instant(
                self.postes, self.lignes, t, reseau.lignes_hors_service(indisponibles),
                self.charges(t, sans_transfo), self.sources, seuils,
                bool(self.reglages["check_n1"]), bool(self.reglages["only_new_risks"])))
            t += pas
        return agreger_alertes(analyses, pas), len(analyses)

    def executer(self, debut: datetime, horizon_h: int | None = None, consignations: list[Element] = (),
                 envoyer_mail: bool = False, forcer: bool = False) -> RapportSurcharges:
        """Analyse la période et, si demandé, envoie les alertes jamais envoyées.

        Args:
            debut: premier instant (arrondi à l'heure).
            horizon_h: durée analysée en heures (défaut : ``surcharges.default_horizon_h``).
            consignations: ouvrages mis hors service en plus des données (scénario).
            envoyer_mail: envoyer un mail si de nouvelles alertes apparaissent.
            forcer: renvoyer aussi les alertes déjà envoyées.
        """
        debut = self.reseau.arrondir(debut)
        horizon_h = int(self.reglages["default_horizon_h"] if horizon_h is None else horizon_h)
        consignations = list(consignations)
        alertes, n = self.analyser_periode(debut, horizon_h, consignations)

        etat = chemin(self.cfg["paths"].get("alert_state", "data/alertes_envoyees.json"))
        deja = set() if forcer else _lire_etat(etat)
        nouvelles = [a for a in alertes if a.cle not in deja]
        envoi = None
        fin = debut + timedelta(hours=horizon_h)
        if envoyer_mail and nouvelles:
            cfg_mail = self.cfg.get("mail") or {}
            msg = construire_message(nouvelles, (debut, fin), [e.id for e in consignations], cfg_mail)
            envoi = envoyer(msg, cfg_mail, chemin(cfg_mail.get("fallback_dir", "output/mails")))
            if envoi.mode in ("smtp", "fichier"):
                etat.parent.mkdir(parents=True, exist_ok=True)
                etat.write_text(json.dumps(sorted(_lire_etat(etat) | {a.cle for a in nouvelles}), indent=1))
        return RapportSurcharges(debut, fin, n, consignations, alertes, nouvelles, envoi)


def _lire_etat(fichier: Path) -> set[str]:
    return set(json.loads(fichier.read_text())) if fichier.exists() else set()
