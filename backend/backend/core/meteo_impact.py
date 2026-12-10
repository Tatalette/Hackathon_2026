"""Conséquences réseau d'une exposition météo : que se passe-t-il si l'ouvrage touché tombe ?

Un ouvrage exposé à un orage ou à un vent violent devient une perte probable. On compare les
transits (flux DC) avant et après sa perte, sur le réseau courant (complet moins les
consignations simulées) : postes qui perdent leur alimentation, lignes qui passent en surcharge.
Un poste touché est traité comme la perte de son jeu de barres (toutes ses lignes ouvertes).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from .flux_dc import LigneElectrique, calcul_flux
from .surcharges import NIVEAUX, Surcharge, detecter_surcharges


@dataclass(frozen=True)
class Consequences:
    lignes_perdues: tuple[str, ...]
    postes_coupes: tuple[str, ...]
    charge_coupee_mw: float
    surcharges: tuple[Surcharge, ...]

    @property
    def gravite(self) -> str:
        """``coupure`` > ``surcharge`` > ``aucune``."""
        if self.postes_coupes and self.charge_coupee_mw > 1e-6:
            return "coupure"
        return "surcharge" if self.surcharges else "aucune"

    def resume(self) -> str:
        morceaux = []
        if self.gravite == "coupure":
            morceaux.append(f"couperait {', '.join(self.postes_coupes)} ({self.charge_coupee_mw:.0f} MW)")
        if self.surcharges:
            morceaux.append("surchargerait " + ", ".join(f"{s.ligne_id} ({s.taux:.0%})" for s in self.surcharges))
        return " et ".join(morceaux) if morceaux else "n'aurait pas de conséquence sur l'alimentation"


def consequences_perte(
    postes: Sequence[str],
    lignes: Sequence[LigneElectrique],
    lignes_hs: Iterable[str],
    perte: Iterable[str],
    charges_mw: Mapping[str, float],
    sources: Mapping[str, float],
    seuils: Mapping[str, float],
    exclure: Iterable[str] = (),
) -> Consequences:
    """Effet de la perte des lignes ``perte`` sur le réseau privé de ``lignes_hs``.

    Seuls les effets NOUVEAUX sont retenus : un poste déjà coupé, ou une surcharge déjà présente
    au même niveau avant la perte, n'est pas compté. ``exclure`` retire des postes coupés ceux dont
    la coupure va de soi (le poste touché lui-même, quand son jeu de barres tombe).
    """
    hs = set(lignes_hs)
    perdues = tuple(sorted(set(perte) - hs))
    ids = [lg.id for lg in lignes]
    avant = calcul_flux(postes, lignes, [x for x in ids if x not in hs], charges_mw, sources)
    apres = calcul_flux(postes, lignes, [x for x in ids if x not in hs and x not in perdues], charges_mw, sources)
    deja = set(avant.postes_non_alimentes) | set(exclure)
    coupes = tuple(p for p in apres.postes_non_alimentes if p not in deja)
    niveaux_avant = {s.ligne_id: NIVEAUX.index(s.niveau) for s in detecter_surcharges(lignes, avant, seuils)}
    nouvelles = tuple(s for s in detecter_surcharges(lignes, apres, seuils)
                      if NIVEAUX.index(s.niveau) > niveaux_avant.get(s.ligne_id, -1))
    return Consequences(perdues, coupes, sum(charges_mw.get(p, 0.0) for p in coupes), nouvelles)
