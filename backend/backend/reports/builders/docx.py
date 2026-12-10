"""Rapport Word : état du réseau, carte, alertes N-1, secours et contraintes."""

from __future__ import annotations

import io
from typing import Any

from docx import Document
from docx.shared import Cm, Pt, RGBColor

NIVEAUX = {"critique": RGBColor(0xD6, 0x28, 0x28), "majeur": RGBColor(0xE8, 0x66, 0x1C),
           "info": RGBColor(0x4A, 0x7F, 0xB5)}


def _tableau(doc: Document, entetes: list[str], lignes: list[list[Any]]) -> None:
    t = doc.add_table(rows=1, cols=len(entetes))
    t.style = "Light Grid Accent 1"
    for cellule, texte in zip(t.rows[0].cells, entetes, strict=True):
        cellule.text = texte
    for valeurs in lignes:
        for cellule, v in zip(t.add_row().cells, valeurs, strict=True):
            cellule.text = "—" if v is None else str(v)


def construire_docx(contenu: dict[str, Any], carte_png: bytes) -> bytes:
    """``contenu`` : sortie de ``ServiceRapports.contenu`` (titre, état, alertes...)."""
    doc = Document()
    doc.styles["Normal"].font.size = Pt(10)
    doc.add_heading(contenu["titre"], level=0)
    doc.add_paragraph(f"Date étudiée : {contenu['datetime']} ({contenu['source']})  ·  "
                      f"Généré le {contenu['genere_le']}")
    doc.add_paragraph("Prototype pédagogique sur données anonymisées : ne doit pas guider de manœuvres réelles."
                      ).runs[0].italic = True

    doc.add_heading("Synthèse", level=1)
    r = contenu["resume"]
    _tableau(doc, ["Indicateur", "Valeur"], [
        ["Ouvrages indisponibles", r["nb_indisponibles"]],
        ["Postes sans alimentation HTB", ", ".join(r["postes_non_alimentes"]) or "aucun"],
        ["Alertes critiques", r["nb_critiques"]],
        ["Alertes créées par les consignations", r["nb_creees"]],
        ["Points uniques de défaillance", r["nb_spof"]],
    ])

    doc.add_heading("Carte du réseau", level=1)
    doc.add_picture(io.BytesIO(carte_png), height=Cm(18))  # hauteur bornée : la carte tient sur une page
    doc.add_paragraph("Pointillés : lignes indisponibles. Rouge / orange : lignes dont la perte serait "
                      "critique / majeure. Postes rouges : sans alimentation.").runs[0].font.size = Pt(8)

    doc.add_heading("Ouvrages indisponibles", level=1)
    indispo = [lg for lg in contenu["lignes"] if lg["etat"] != "disponible"]
    if indispo:
        _tableau(doc, ["Ligne", "État", "Origine", "Transit (MW)"],
                 [[lg["id"], lg["etat"], lg["origine"], lg["transit_mw"]] for lg in indispo])
    else:
        doc.add_paragraph("Aucun : réseau complet.")

    doc.add_heading("Alertes", level=1)
    if not contenu["alertes"]:
        doc.add_paragraph("Aucune alerte : le critère N-1 est respecté.")
    for a in contenu["alertes"]:
        p = doc.add_paragraph()
        titre = p.add_run(f"[{a['niveau'].upper()}] ")
        titre.bold = True
        titre.font.color.rgb = NIVEAUX.get(a["niveau"])
        p.add_run(a["message"])
        if a["due_aux_consignations"]:
            p.add_run("  (créée par les consignations)").italic = True
        if a["postes_touches"]:
            _tableau(doc, ["Poste", "Conso (MW)", "Reprise (MW)", "Déficit (MW)", "Secours"],
                     [[s["id"], s["conso_mw"], s["reprise_mw"], s["deficit_mw"], s["secours"]]
                      for s in a["postes_touches"]])
        if a["contraintes"]:
            for c in a["contraintes"]:
                doc.add_paragraph(f"{c['ligne_id']} – contrainte {c['numero']} : {c['texte']}", style="List Bullet")

    if contenu["spof"]:
        doc.add_heading("Points uniques de défaillance", level=1)
        _tableau(doc, ["Liaison", "Circuits restants", "Postes dépendants"],
                 [[s["liaison"], s["circuits_restants"], ", ".join(s["postes_dependants"])] for s in contenu["spof"]])

    tampon = io.BytesIO()
    doc.save(tampon)
    return tampon.getvalue()
