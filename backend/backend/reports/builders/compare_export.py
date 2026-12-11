"""Export d'une comparaison multicritère en json, csv, xlsx, html, docx, pdf."""

from __future__ import annotations

import csv
import io
import json
from html import escape
from typing import Any


def exporter_json(donnees: dict[str, Any]) -> bytes:
    return json.dumps(donnees, ensure_ascii=False, indent=2).encode("utf-8")


def exporter_csv(donnees: dict[str, Any]) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["section", "id", "valeur_a", "valeur_b"])
    for lg in donnees.get("lignes_changees", []):
        w.writerow(["ligne", lg["id"], lg.get("etat_a", ""), lg.get("etat_b", "")])
    for p in donnees.get("postes_changes", []):
        w.writerow(["poste", p["id"], p.get("statut_a", ""), p.get("statut_b", "")])
    for s in donnees.get("secours_changes", []):
        w.writerow(["secours", s["id"], s.get("secours_a", ""), s.get("secours_b", "")])
    for a in donnees.get("alertes_nouvelles", []):
        w.writerow(["alerte_nouvelle", a.get("id", ""), "", a.get("message", "")])
    for a in donnees.get("alertes_levees", []):
        w.writerow(["alerte_levee", a.get("id", ""), a.get("message", ""), ""])
    return buf.getvalue().encode("utf-8")


def exporter_xlsx(donnees: dict[str, Any]) -> bytes:
    from openpyxl import Workbook
    wb = Workbook()

    ws = wb.active
    ws.title = "Résumé"
    r = donnees.get("resume", {})
    ws.append(["Indicateur", "A", "B"])
    for cle in ("nb_indisponibles", "nb_postes_non_alimentes", "nb_critiques", "nb_spof"):
        vals = r.get(cle, {})
        if isinstance(vals, dict):
            ws.append([cle, vals.get("a", ""), vals.get("b", "")])
    ws.append(["nb_lignes_changees", r.get("nb_lignes_changees", 0), ""])
    ws.append(["nb_postes_changes", r.get("nb_postes_changes", 0), ""])
    ws.append(["nb_alertes_nouvelles", r.get("nb_alertes_nouvelles", 0), ""])
    ws.append(["nb_alertes_levees", r.get("nb_alertes_levees", 0), ""])

    ws2 = wb.create_sheet("Lignes")
    ws2.append(["Ligne", "État A", "État B"])
    for lg in donnees.get("lignes_changees", []):
        ws2.append([lg["id"], lg.get("etat_a", ""), lg.get("etat_b", "")])

    ws3 = wb.create_sheet("Postes")
    ws3.append(["Poste", "Statut A", "Statut B"])
    for p in donnees.get("postes_changes", []):
        ws3.append([p["id"], p.get("statut_a", ""), p.get("statut_b", "")])

    ws4 = wb.create_sheet("Alertes")
    ws4.append(["Type", "ID", "Niveau", "Message"])
    for a in donnees.get("alertes_nouvelles", []):
        ws4.append(["nouvelle", a.get("id", ""), a.get("niveau", ""), a.get("message", "")])
    for a in donnees.get("alertes_levees", []):
        ws4.append(["levée", a.get("id", ""), a.get("niveau", ""), a.get("message", "")])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


STYLE_HTML = """body{font-family:system-ui,sans-serif;max-width:960px;margin:24px auto;color:#1d2b24}
table{border-collapse:collapse;margin:8px 0 16px}td,th{border:1px solid #ccc;padding:4px 8px;font-size:13px}
th{background:#f4f4f4}.mieux{color:#2e7d4f}.pire{color:#d62828}.neutre{color:#666}
@media print{body{margin:0}}"""


def exporter_html(donnees: dict[str, Any]) -> bytes:
    a_meta = donnees.get("a", {})
    b_meta = donnees.get("b", {})
    r = donnees.get("resume", {})

    def _table(entetes: list[str], lignes: list[list[str]]) -> str:
        tete = "".join(f"<th>{escape(h)}</th>" for h in entetes)
        corps = "".join("<tr>" + "".join(f"<td>{escape(str(v))}</td>" for v in lg) + "</tr>" for lg in lignes)
        return f"<table><tr>{tete}</tr>{corps}</table>"

    morceaux = [
        f"<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
        f"<title>Comparaison d'instantanés</title><style>{STYLE_HTML}</style></head><body>",
        "<h1>Comparaison d'instantanés</h1>",
        f"<p><b>A</b> : {escape(a_meta.get('label', ''))} ({escape(a_meta.get('date_heure', ''))}) — "
        f"<b>B</b> : {escape(b_meta.get('label', ''))} ({escape(b_meta.get('date_heure', ''))})</p>",
        "<h2>Résumé</h2>",
        _table(["Indicateur", "A", "B"], [
            [cle, str(r.get(cle, {}).get("a", "")), str(r.get(cle, {}).get("b", ""))]
            for cle in ("nb_indisponibles", "nb_postes_non_alimentes", "nb_critiques", "nb_spof")
        ]),
    ]
    if donnees.get("lignes_changees"):
        morceaux.append("<h2>Lignes modifiées</h2>")
        morceaux.append(_table(["Ligne", "État A", "État B"],
                               [[lg["id"], lg.get("etat_a", "—"), lg.get("etat_b", "—")]
                                for lg in donnees["lignes_changees"]]))
    if donnees.get("postes_changes"):
        morceaux.append("<h2>Postes modifiés</h2>")
        morceaux.append(_table(["Poste", "Statut A", "Statut B"],
                               [[p["id"], p.get("statut_a", "—"), p.get("statut_b", "—")]
                                for p in donnees["postes_changes"]]))
    if donnees.get("alertes_nouvelles"):
        morceaux.append("<h2>Alertes nouvelles (B)</h2>")
        morceaux.append(_table(["ID", "Niveau", "Message"],
                               [[a.get("id", ""), a.get("niveau", ""), a.get("message", "")]
                                for a in donnees["alertes_nouvelles"]]))
    if donnees.get("alertes_levees"):
        morceaux.append("<h2>Alertes levées (A → B)</h2>")
        morceaux.append(_table(["ID", "Niveau", "Message"],
                               [[a.get("id", ""), a.get("niveau", ""), a.get("message", "")]
                                for a in donnees["alertes_levees"]]))
    morceaux.append("</body></html>")
    return "\n".join(morceaux).encode("utf-8")


def exporter_docx(donnees: dict[str, Any]) -> bytes:
    from docx import Document
    from docx.shared import Pt

    doc = Document()
    doc.styles["Normal"].font.size = Pt(10)
    doc.add_heading("Comparaison d'instantanés", level=0)
    a_meta = donnees.get("a", {})
    b_meta = donnees.get("b", {})
    doc.add_paragraph(
        f"A : {a_meta.get('label', '')} ({a_meta.get('date_heure', '')})  ·  "
        f"B : {b_meta.get('label', '')} ({b_meta.get('date_heure', '')})")

    def _tableau(entetes: list[str], lignes: list[list[Any]]) -> None:
        t = doc.add_table(rows=1, cols=len(entetes))
        t.style = "Light Grid Accent 1"
        for cellule, texte in zip(t.rows[0].cells, entetes, strict=True):
            cellule.text = texte
        for valeurs in lignes:
            for cellule, v in zip(t.add_row().cells, valeurs, strict=True):
                cellule.text = "—" if v is None else str(v)

    doc.add_heading("Résumé", level=1)
    r = donnees.get("resume", {})
    _tableau(["Indicateur", "A", "B"], [
        [cle, str(r.get(cle, {}).get("a", "")), str(r.get(cle, {}).get("b", ""))]
        for cle in ("nb_indisponibles", "nb_postes_non_alimentes", "nb_critiques", "nb_spof")
    ])

    if donnees.get("lignes_changees"):
        doc.add_heading("Lignes modifiées", level=1)
        _tableau(["Ligne", "État A", "État B"],
                 [[lg["id"], lg.get("etat_a", "—"), lg.get("etat_b", "—")] for lg in donnees["lignes_changees"]])
    if donnees.get("postes_changes"):
        doc.add_heading("Postes modifiés", level=1)
        _tableau(["Poste", "Statut A", "Statut B"],
                 [[p["id"], p.get("statut_a", "—"), p.get("statut_b", "—")] for p in donnees["postes_changes"]])
    if donnees.get("alertes_nouvelles"):
        doc.add_heading("Alertes nouvelles (B)", level=1)
        _tableau(["ID", "Niveau", "Message"],
                 [[a.get("id", ""), a.get("niveau", ""), a.get("message", "")] for a in donnees["alertes_nouvelles"]])
    if donnees.get("alertes_levees"):
        doc.add_heading("Alertes levées (A → B)", level=1)
        _tableau(["ID", "Niveau", "Message"],
                 [[a.get("id", ""), a.get("niveau", ""), a.get("message", "")] for a in donnees["alertes_levees"]])

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
