"""Comparaison de deux états (dates) heure par heure : périodes, tableau et différences.

Chaque état est comparé à partir de 0 h du jour de sa date, sur un jour (24 h), une semaine
(7 jours) ou un mois (jusqu'au même jour du mois suivant). Les lignes sont alignées par rang
d'heure : la ligne k donne la k-ième heure de chaque état. Différence = état 2 − état 1.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

PERIODES = ("jour", "semaine", "mois")


def debut_periode(d: datetime) -> datetime:
    return datetime.combine(d.date(), time())


def fin_periode(debut: datetime, periode: str) -> datetime:
    """Fin exclue de la période qui commence à ``debut``."""
    if periode == "jour":
        return debut + timedelta(days=1)
    if periode == "semaine":
        return debut + timedelta(days=7)
    if periode == "mois":
        annee, mois = (debut.year + 1, 1) if debut.month == 12 else (debut.year, debut.month + 1)
        jour = min(debut.day, calendar.monthrange(annee, mois)[1])
        return datetime.combine(date(annee, mois, jour), time())
    raise ValueError(f"période inconnue : {periode} (attendu : {', '.join(PERIODES)})")


def heures(d: datetime, periode: str) -> list[datetime]:
    """Heures de la période d'un état, de 0 h du jour de ``d`` à la fin (exclue)."""
    debut = debut_periode(d)
    n = int((fin_periode(debut, periode) - debut) / timedelta(hours=1))
    return [debut + timedelta(hours=k) for k in range(n)]


def colonnes_temps(periode: str) -> list[str]:
    """Colonnes de repère avant les valeurs : heure ; jour et heure ; semaine, jour et heure."""
    return {"jour": ["Heure"], "semaine": ["Jour", "Heure"], "mois": ["Semaine", "Jour", "Heure"]}[periode]


@dataclass(frozen=True)
class LigneComparaison:
    reperes: tuple[str, ...]       # selon la période : (heure,), (jour, heure), (semaine, jour, heure)
    valeur_1: float | None         # MWh ; None si l'état n'a pas cette heure ou pas de donnée
    valeur_2: float | None

    @property
    def difference(self) -> float | None:
        if self.valeur_1 is None or self.valeur_2 is None:
            return None
        return round(self.valeur_2 - self.valeur_1, 2)


def tableau(periode: str, valeurs_1: list[float | None], valeurs_2: list[float | None]) -> list[LigneComparaison]:
    """Lignes du tableau : une par rang d'heure, jusqu'à la plus longue des deux périodes."""
    lignes = []
    for k in range(max(len(valeurs_1), len(valeurs_2))):
        jour, heure = divmod(k, 24)
        repere_heure = f"{heure:02d}:00"
        reperes = {"jour": (repere_heure,),
                   "semaine": (f"Jour {jour + 1}", repere_heure),
                   "mois": (f"Semaine {jour // 7 + 1}", f"Jour {jour + 1}", repere_heure)}[periode]
        lignes.append(LigneComparaison(reperes, valeurs_1[k] if k < len(valeurs_1) else None,
                                       valeurs_2[k] if k < len(valeurs_2) else None))
    return lignes
