"""Image PNG du réseau (matplotlib) pour les rapports, sans dépendre du navigateur."""

from __future__ import annotations

import io
from typing import Any

import matplotlib

matplotlib.use("Agg")  # rendu sans écran (serveur)
import matplotlib.pyplot as plt  # noqa: E402

from ..core.topology import Reseau  # noqa: E402

COULEUR_NIVEAU = {"critique": "#d62828", "majeur": "#e8661c", "info": "#f0c419"}


def rendre_carte(reseau: Reseau, etats: dict[str, str], couleurs_etats: dict[str, dict[str, str]],
                 lignes_alerte: dict[str, str], postes_coupes: set[str], titre: str) -> bytes:
    """PNG : lignes colorées (état, ou niveau d'alerte si leur perte est critique), postes coupés en rouge."""
    fig, ax = plt.subplots(figsize=(6, 8.5), dpi=150)
    for lg in reseau.lignes.values():
        a, b = reseau.postes[lg.poste_a], reseau.postes[lg.poste_b]
        if a.lat is None or b.lat is None:
            continue
        etat = etats.get(lg.id, "disponible")
        decal = {"A": 0.004, "B": -0.004}.get(lg.circuit or "", 0)
        if etat != "disponible":
            style: dict[str, Any] = {"color": couleurs_etats[etat]["color"], "linestyle": "--", "linewidth": 2}
        else:
            style = {"color": COULEUR_NIVEAU.get(lignes_alerte.get(lg.id, ""), couleurs_etats["disponible"]["color"]),
                     "linewidth": 2.5}
        ax.plot([a.lon + decal, b.lon + decal], [a.lat + decal, b.lat + decal], zorder=1, **style)
    for p in reseau.postes.values():
        if p.lat is None:
            continue
        ax.scatter(p.lon, p.lat, s=40, zorder=2, edgecolors="#1d2b24",
                   c="#d62828" if p.id in postes_coupes else ("#2e7d4f" if p.is_source else "white"))
        ax.annotate(p.id, (p.lon, p.lat), xytext=(4, 2), textcoords="offset points", fontsize=6)
    ax.set_title(titre, fontsize=10)
    ax.set_aspect(1.35)
    ax.axis("off")
    tampon = io.BytesIO()
    fig.savefig(tampon, format="png", bbox_inches="tight")
    plt.close(fig)
    return tampon.getvalue()
