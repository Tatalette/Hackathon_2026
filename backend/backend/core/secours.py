"""Analyse des possibilités de secours : consommation de la semaine vs capacité de reprise (H8, H9, H11)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from .models import Secours, StatutSecours


def semaine_iso(date: datetime) -> int:
    return date.isocalendar().week


@dataclass
class DonneesSecours:
    conso: dict[tuple[str, int], float]               # (poste, semaine) -> MW
    reprise: dict[tuple[str, str], float | None]      # (poste, saison) -> MW (None = inconnue)
    saisons: dict[str, list[list[int]]]               # saison -> plages de semaines [[debut, fin], ...]

    def saison(self, date: datetime) -> str:
        semaine = semaine_iso(date)
        for nom, plages in self.saisons.items():
            if any(debut <= semaine <= fin for debut, fin in plages):
                return nom
        return next(iter(self.saisons))

    def conso_semaine(self, poste: str, date: datetime) -> float | None:
        semaine = semaine_iso(date)
        # La semaine ISO 53 n'existe pas dans la matrice : on prend la 52
        return self.conso.get((poste, semaine), self.conso.get((poste, min(semaine, 52))))

    def evaluer(self, poste: str, date: datetime) -> Secours:
        """Statut : total si déficit nul, partiel si 0 < déficit < conso, nul si reprise = 0,
        inconnu si la consommation ou la reprise n'est pas connue (H9, H10)."""
        conso = self.conso_semaine(poste, date)
        reprise = self.reprise.get((poste, self.saison(date)))
        if conso is None or reprise is None:
            return Secours(poste, conso, reprise, None, StatutSecours.INCONNU)
        deficit = round(max(0.0, conso - reprise), 2)
        if reprise <= 0:
            statut = StatutSecours.NUL
        elif deficit == 0:
            statut = StatutSecours.TOTAL
        else:
            statut = StatutSecours.PARTIEL
        return Secours(poste, round(conso, 2), reprise, deficit, statut)

    def evaluer_postes(self, postes: list[str], date: datetime) -> list[Secours]:
        return [self.evaluer(p, date) for p in sorted(postes)]

    @staticmethod
    def mw(secours: list[Secours]) -> float:
        return round(sum(s.conso_mw or 0.0 for s in secours), 2)
