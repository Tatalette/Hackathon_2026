"""Rapport HTML autonome (imprimable, carte intégrée en base64)."""

from __future__ import annotations

import base64
from html import escape
from typing import Any

STYLE = """body{font-family:system-ui,sans-serif;max-width:900px;margin:24px auto;color:#1d2b24}
table{border-collapse:collapse;margin:6px 0 14px}td,th{border:1px solid #ccc;padding:3px 8px;font-size:13px}
.critique{color:#d62828}.majeur{color:#e8661c}.info{color:#4a7fb5}.note{color:#666;font-style:italic}
img{max-width:520px}@media print{body{margin:0}}"""


def _table(entetes: list[str], lignes: list[list[Any]]) -> str:
    tete = "".join(f"<th>{escape(h)}</th>" for h in entetes)
    corps = "".join("<tr>" + "".join(f"<td>{escape('—' if v is None else str(v))}</td>" for v in ligne) + "</tr>"
                    for ligne in lignes)
    return f"<table><tr>{tete}</tr>{corps}</table>"


def construire_html(contenu: dict[str, Any], carte_png: bytes) -> bytes:
    r = contenu["resume"]
    morceaux = [
        f"<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'><title>{escape(contenu['titre'])}</title>"
        f"<style>{STYLE}</style></head><body>",
        f"<h1>{escape(contenu['titre'])}</h1>",
        f"<p>Date étudiée : {escape(contenu['datetime'])} ({escape(contenu['source'])}) · "
        f"généré le {escape(contenu['genere_le'])}</p>",
        "<p class='note'>Prototype pédagogique sur données anonymisées.</p>",
        "<h2>Synthèse</h2>",
        _table(["Indicateur", "Valeur"], [
            ["Ouvrages indisponibles", r["nb_indisponibles"]],
            ["Postes sans alimentation HTB", ", ".join(r["postes_non_alimentes"]) or "aucun"],
            ["Alertes critiques", r["nb_critiques"]],
            ["Alertes créées par les consignations", r["nb_creees"]]]),
        f"<h2>Carte</h2><img alt='Carte du réseau' src='data:image/png;base64,{base64.b64encode(carte_png).decode()}'>",
        "<h2>Alertes</h2>",
    ]
    if not contenu["alertes"]:
        morceaux.append("<p>Aucune alerte : le critère N-1 est respecté.</p>")
    for a in contenu["alertes"]:
        morceaux.append(f"<p><b class='{escape(a['niveau'])}'>[{escape(a['niveau'].upper())}]</b> "
                        f"{escape(a['message'])}</p>")
        if a["postes_touches"]:
            morceaux.append(_table(["Poste", "Conso (MW)", "Reprise (MW)", "Déficit (MW)", "Secours"],
                                   [[s["id"], s["conso_mw"], s["reprise_mw"], s["deficit_mw"], s["secours"]]
                                    for s in a["postes_touches"]]))
    morceaux.append("</body></html>")
    return "".join(morceaux).encode("utf-8")
