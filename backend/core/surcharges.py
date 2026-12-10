"""Risques de surcharge et de coupure en N et en N-1, agrégés en alertes sur une période.

Complète l'analyse topologique de ``n1.py`` par le calcul des transits (``flux_dc.py``) :
quand une ligne s'ouvre, sa puissance se reporte sur les autres, qui peuvent dépasser leur
capacité.

Pour un instant donné :
1. état N : flux DC avec les lignes indisponibles retirées ;
2. N-1 : pour chaque ligne encore en service, flux DC sans elle → surcharges et coupures ;
3. référence : la même analyse sur le réseau complet, à la même consommation. Un constat déjà
   présent dans la référence est une fragilité permanente (ex. poste en antenne), pas un risque
   créé par les indisponibilités : il n'est pas remonté.
Sur une période, les constats identiques à des instants consécutifs forment une seule alerte.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta

from .flux_dc import LigneElectrique, ResultatFlux, calcul_flux

NIVEAUX = ("vigilance", "critique")
EPS_MW = 1e-6


@dataclass(frozen=True)
class Surcharge:
    ligne_id: str
    flux_mw: float          # valeur absolue
    capacite_mw: float
    taux: float             # flux / capacité (1.0 = 100 %)
    niveau: str             # vigilance | critique


@dataclass(frozen=True)
class Contingence:
    """Effet de la perte simulée d'une ligne supplémentaire."""

    ligne_perdue: str
    surcharges: tuple[Surcharge, ...]
    postes_coupes: tuple[str, ...]
    charge_coupee_mw: float


@dataclass(frozen=True)
class AnalyseFlux:
    instant: datetime
    indisponibles: tuple[str, ...]
    base: ResultatFlux
    surcharges_base: tuple[Surcharge, ...]
    contingences: tuple[Contingence, ...]
    reference: AnalyseFlux | None = None


@dataclass
class AlerteSurcharge:
    """Alerte agrégée : même type, même ligne touchée, même cause, instants consécutifs."""

    type: str                       # surcharge | risque_n1_surcharge | risque_n1_coupure
    niveau: str                     # vigilance | critique
    ligne_concernee: str | None     # ligne surchargée (None pour une coupure)
    ligne_perdue: str | None        # perte simulée à l'origine du risque (None en état N)
    debut: datetime
    fin: datetime
    taux_max: float | None = None
    flux_max_mw: float | None = None
    capacite_mw: float | None = None
    postes_coupes: tuple[str, ...] = ()
    charge_coupee_max_mw: float = 0.0
    indisponibles: set[str] = field(default_factory=set)

    @property
    def cle(self) -> str:
        """Identifiant stable, pour ne pas renvoyer deux fois la même alerte."""
        return "|".join((self.type, self.ligne_concernee or "-", self.ligne_perdue or "-", self.debut.isoformat()))

    @property
    def message(self) -> str:
        periode = f"du {self.debut:%d/%m/%Y %Hh} au {self.fin:%d/%m/%Y %Hh}"
        if self.type == "surcharge":
            return (f"{self.ligne_concernee} est en surcharge {periode} : jusqu'à {self.flux_max_mw:.0f} MW "
                    f"pour une capacité de {self.capacite_mw:.0f} MW ({self.taux_max:.0%}).")
        if self.type == "risque_n1_surcharge":
            return (f"Si {self.ligne_perdue} est perdue {periode}, la puissance se reporte sur "
                    f"{self.ligne_concernee} : jusqu'à {self.flux_max_mw:.0f} MW pour "
                    f"{self.capacite_mw:.0f} MW de capacité ({self.taux_max:.0%}).")
        verbe = "perd son" if len(self.postes_coupes) == 1 else "perdent leur"
        return (f"Si {self.ligne_perdue} est perdue {periode}, {', '.join(self.postes_coupes)} {verbe} "
                f"alimentation (jusqu'à {self.charge_coupee_max_mw:.0f} MW coupés).")


def _rang(niveau: str) -> int:
    return NIVEAUX.index(niveau)


def detecter_surcharges(lignes: Sequence[LigneElectrique], flux: ResultatFlux,
                        seuils: Mapping[str, float]) -> tuple[Surcharge, ...]:
    """Lignes dont |flux| / capacité atteint un seuil ; le niveau retenu est le plus élevé atteint."""
    ordre = sorted(seuils.items(), key=lambda kv: kv[1], reverse=True)
    out = []
    for lg in lignes:
        f = abs(flux.flux_mw.get(lg.id, 0.0))
        taux = f / lg.capacite_mw
        niveau = next((nom for nom, s in ordre if taux >= s), None)
        if niveau:
            out.append(Surcharge(lg.id, f, lg.capacite_mw, taux, niveau))
    return tuple(out)


def analyser_instant(
    postes: Sequence[str],
    lignes: Sequence[LigneElectrique],
    instant: datetime,
    lignes_hs: Iterable[str],
    charges_mw: Mapping[str, float],
    sources: Mapping[str, float],
    seuils: Mapping[str, float],
    check_n1: bool = True,
    avec_reference: bool = False,
) -> AnalyseFlux:
    """État N puis, si demandé, perte simulée de chaque ligne encore en service.

    Avec ``avec_reference``, la même analyse sur le réseau complet est jointe au résultat, pour
    séparer les risques créés par les indisponibilités des fragilités permanentes.
    """
    hs = set(lignes_hs)
    en_service = [lg.id for lg in lignes if lg.id not in hs]
    base = calcul_flux(postes, lignes, en_service, charges_mw, sources)

    contingences = []
    if check_n1:
        deja_coupes = set(base.postes_non_alimentes)
        for perdue in en_service:
            res = calcul_flux(postes, lignes, [x for x in en_service if x != perdue], charges_mw, sources)
            coupes = tuple(p for p in res.postes_non_alimentes if p not in deja_coupes)
            contingences.append(Contingence(perdue, detecter_surcharges(lignes, res, seuils), coupes,
                                            sum(charges_mw.get(p, 0.0) for p in coupes)))

    reference = None
    if avec_reference and hs:
        reference = analyser_instant(postes, lignes, instant, (), charges_mw, sources, seuils, check_n1)
    analyse = AnalyseFlux(instant, tuple(sorted(hs)), base, detecter_surcharges(lignes, base, seuils),
                          tuple(contingences), reference)
    if avec_reference and not hs:
        # Sans indisponibilité, l'état analysé EST le réseau complet : tout constat est permanent.
        analyse = replace(analyse, reference=replace(analyse))
    return analyse


def _constats(a: AnalyseFlux) -> list[AlerteSurcharge]:
    """Constats bruts d'un instant (chacun sous la forme d'une alerte d'un seul instant)."""
    ref_base: dict[str, int] = {}
    ref_n1: dict[tuple[str, str], int] = {}
    ref_coupes: dict[str, set[str]] = {}
    if a.reference:
        ref_base = {s.ligne_id: _rang(s.niveau) for s in a.reference.surcharges_base}
        for c in a.reference.contingences:
            ref_coupes[c.ligne_perdue] = set(c.postes_coupes)
            for s in c.surcharges:
                ref_n1[(c.ligne_perdue, s.ligne_id)] = _rang(s.niveau)

    indispo = set(a.indisponibles)
    out = [AlerteSurcharge("surcharge", s.niveau, s.ligne_id, None, a.instant, a.instant, s.taux, s.flux_mw,
                           s.capacite_mw, indisponibles=set(indispo))
           for s in a.surcharges_base if ref_base.get(s.ligne_id, -1) < _rang(s.niveau)]
    base = {s.ligne_id: _rang(s.niveau) for s in a.surcharges_base}
    for c in a.contingences:
        for s in c.surcharges:
            # Déjà en surcharge en N au même niveau, ou déjà présent sur le réseau complet : pas nouveau.
            rang = _rang(s.niveau)
            if base.get(s.ligne_id, -1) >= rang or ref_n1.get((c.ligne_perdue, s.ligne_id), -1) >= rang:
                continue
            out.append(AlerteSurcharge("risque_n1_surcharge", s.niveau, s.ligne_id, c.ligne_perdue, a.instant,
                                       a.instant, s.taux, s.flux_mw, s.capacite_mw, indisponibles=set(indispo)))
        if c.ligne_perdue in ref_coupes and set(c.postes_coupes) <= ref_coupes[c.ligne_perdue]:
            continue
        if c.postes_coupes and c.charge_coupee_mw > EPS_MW:
            out.append(AlerteSurcharge("risque_n1_coupure", "critique", None, c.ligne_perdue, a.instant, a.instant,
                                       postes_coupes=c.postes_coupes, charge_coupee_max_mw=c.charge_coupee_mw,
                                       indisponibles=set(indispo)))
    return out


def agreger_alertes(analyses: Sequence[AnalyseFlux], pas: timedelta) -> list[AlerteSurcharge]:
    """Fusionne les constats identiques sur des instants consécutifs (pires valeurs retenues).

    Tri : critique d'abord, puis par date de début.
    """
    ouvertes: dict[tuple, AlerteSurcharge] = {}
    fermees: list[AlerteSurcharge] = []
    for a in sorted(analyses, key=lambda x: x.instant):
        for c in _constats(a):
            cle = (c.type, c.ligne_concernee, c.ligne_perdue, c.postes_coupes)
            cur = ouvertes.get(cle)
            if cur and c.debut - cur.fin <= pas:
                cur.fin = c.fin
                cur.indisponibles |= c.indisponibles
                if _rang(c.niveau) > _rang(cur.niveau):
                    cur.niveau = c.niveau
                if c.taux_max is not None and c.taux_max > (cur.taux_max or 0):
                    cur.taux_max, cur.flux_max_mw = c.taux_max, c.flux_max_mw
                cur.charge_coupee_max_mw = max(cur.charge_coupee_max_mw, c.charge_coupee_max_mw)
            else:
                if cur:
                    fermees.append(cur)
                ouvertes[cle] = c
    fermees.extend(ouvertes.values())
    return sorted(fermees, key=lambda x: (-_rang(x.niveau), x.debut, x.cle))
