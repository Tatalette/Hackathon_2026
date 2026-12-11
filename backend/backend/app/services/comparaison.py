"""Comparaison de deux états : consommation alimentée heure par heure, exportée en ODS ou CSV.

Consommation alimentée d'une heure (MWh) = somme, sur les postes alimentés à cette heure, de la
consommation de la semaine (matrice des coachs) × profil horaire (``flux.hourly_profile``). Un
poste coupé par les indisponibilités du moment, ou dont le transformateur est consigné, compte 0.
Une heure hors des séries (ni historique ni prévision) reste vide.

Un état peut porter sur le réseau simulé (mode simulation de l'interface) : celui envoyé par
l'interface, à défaut celui enregistré (base ``simulation.db``), à défaut le réseau réel (le réseau
simulé n'a pas encore été modifié). L'alimentation est alors calculée sur ce réseau, avec l'état
réel du moment pour les lignes non forcées. Un poste ajouté en simulation n'a pas de consommation
connue.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from ...core.comparaison import PERIODES, colonnes_temps, heures, postes_alimentes_simules, tableau
from ...core.export_tableau import TYPE_ODS, csv_comparaison, ods_comparaison
from ...core.models import TypeElement
from ...data.simulation_repo import SimulationRepository
from ..errors import ErreurApi
from .reseau import ServiceReseau

FORMATS = {"ods": TYPE_ODS, "csv": "text/csv; charset=utf-8"}
LIBELLES_PERIODE = {"jour": "une journée", "semaine": "une semaine", "mois": "un mois"}


class ServiceComparaison:
    def __init__(self, reseau: ServiceReseau, cfg: dict[str, Any],
                 depot_simulation: SimulationRepository | None = None):
        self.reseau = reseau
        self.depot_simulation = depot_simulation
        self.profil = (cfg.get("flux") or {}).get("hourly_profile") or [1.0] * 24
        self._cache: dict[tuple, float] = {}

    def reseau_simule(self) -> dict[str, Any] | None:
        """Réseau du mode simulation enregistré ; ``None`` s'il n'y en a pas."""
        return self.depot_simulation.lire_reseau() if self.depot_simulation else None

    def conso_alimentee(self, date: datetime, simule: dict[str, Any] | None = None,
                        cache: dict[tuple, set[str]] | None = None) -> float | None:
        """Consommation des postes alimentés à cette heure (MWh) ; ``None`` hors des séries.

        ``simule`` : réseau simulé (voir ``reseau_simule``) à la place du réseau réel ; ``cache``
        garde alors son alimentation par combinaison d'ouvrages hors service.
        """
        try:
            _, indisponibles = self.reseau.etat(date)
        except ErreurApi:
            return None
        topologie = self.reseau.repo.reseau
        lignes_hs = topologie.lignes_hors_service(indisponibles)
        postes_hs = frozenset(e.id for e in indisponibles if e.type is TypeElement.JEU_DE_BARRES)
        sans_conso = frozenset(e.id for e in indisponibles if e.type is TypeElement.DISJONCTEUR_TRANSFO)
        # L'alimentation ne dépend que des ouvrages hors service : calculée une fois par combinaison.
        cle = (frozenset(lignes_hs), postes_hs)
        if simule is not None:
            cache = cache if cache is not None else {}
            if cle not in cache:
                cache[cle] = postes_alimentes_simules(simule["postes"], simule["lignes"], lignes_hs, postes_hs)
            alimentes = cache[cle]
        else:
            if cle not in self._cache:
                self._cache[cle] = topologie.postes_alimentes(lignes_hs, postes_hs)
            alimentes = self._cache[cle]
        secours = self.reseau.secours
        total = 0.0
        for poste in alimentes - sans_conso:
            conso = secours.conso_semaine(poste, date)
            if conso is not None:
                total += conso * self.profil[date.hour]
        return round(total, 2)

    def exporter(self, etats: list[tuple[str, datetime, bool, dict[str, Any] | None]], periode: str,
                 format_: str) -> tuple[bytes, str, str]:
        """Fichier de comparaison des deux états (nom, date, réseau simulé ?, réseau simulé envoyé
        par l'interface ou ``None``) : (contenu, type MIME, nom de fichier)."""
        if periode not in PERIODES:
            raise ErreurApi("PERIODE_INCONNUE", f"période inconnue : {periode} (attendu : {', '.join(PERIODES)})")
        if format_ not in FORMATS:
            raise ErreurApi("FORMAT_INCONNU", f"format inconnu : {format_} (attendu : {', '.join(FORMATS)})")
        if len(etats) != 2:
            raise ErreurApi("ETATS_INVALIDES", "il faut exactement deux états à comparer")
        (nom_1, date_1, _, _), (nom_2, date_2, _, _) = etats
        enregistre = self.reseau_simule() if any(s and r is None for _, _, s, r in etats) else None
        valeurs = []
        for _, d, sur_simulation, envoye in etats:
            # Sans réseau simulé (jamais modifié), l'état simulation est calculé sur le réseau réel.
            reseau = (envoye or enregistre) if sur_simulation else None
            cache = {} if reseau is not None else None
            valeurs.append([self.conso_alimentee(h, reseau, cache) for h in heures(d, periode)])
        lignes = tableau(periode, valeurs[0], valeurs[1])
        entetes = [*colonnes_temps(periode), nom_1, nom_2, "Différence"]
        jour = "%d/%m/%Y"
        if format_ == "csv":
            contenu = csv_comparaison(entetes, lignes)
        else:
            contenu = ods_comparaison(
                f"Comparaison : {nom_1} et {nom_2}",
                [f"Consommation alimentée heure par heure (MWh), sur {LIBELLES_PERIODE[periode]} à compter "
                 "de 0 h du jour de chaque état.",
                 f"{nom_1} : à partir du {date_1:{jour}} ; {nom_2} : à partir du {date_2:{jour}}.",
                 *[f"{nom} : réseau simulé (mode simulation)." for nom, _, s, _ in etats if s],
                 f"Différence = {nom_2} − {nom_1} : rouge si négative, vert si positive, blanc si nulle."],
                entetes, lignes)
        nom = f"comparaison_{periode}_{date_1:%Y-%m-%d}_{date_2:%Y-%m-%d}.{format_}"
        return contenu, FORMATS[format_], nom
