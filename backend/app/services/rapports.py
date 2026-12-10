"""Génération des rapports (docx, html, pdf) à partir d'une situation du réseau."""

from __future__ import annotations

import base64
import binascii
import re
import secrets
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

from ...core.models import Element, en_dict
from ...reports.builders.docx import construire_docx
from ...reports.builders.html import construire_html
from ...reports.map_render import rendre_carte
from ..errors import ErreurApi
from .reseau import ServiceReseau

NOM_FICHIER_SUR = re.compile(r"^rapport_[0-9T\-]+_[a-z]+_[0-9a-f]{6}\.(docx|html|pdf)$")
TITRES = {"passe": "Rapport de situation passée", "futur": "Rapport de chantier prévisionnel",
          "simulation": "Rapport de simulation de consignation"}


class ServiceRapports:
    def __init__(self, service: ServiceReseau, dossier: Path):
        self.service = service
        self.dossier = dossier

    def contenu(self, type_: str, date: datetime, consignations: list[Element]) -> tuple[dict[str, Any], bytes]:
        etat, analyse, alertes = self.service.situation(date, consignations)
        alertes_d = en_dict(alertes)
        niveau_ligne = {a["cause"]["perte_simulee"]["id"]: a["niveau"] for a in alertes_d
                        if a["cause"]["perte_simulee"] and a["niveau"] != "info"}
        carte = rendre_carte(self.service.repo.reseau, {lg.id: lg.etat for lg in etat.lignes},
                             self.service.cfg["states"]["ui"], niveau_ligne, set(analyse.postes_non_alimentes),
                             f"Réseau HTB – {etat.datetime:%d/%m/%Y %Hh}")
        contenu = {
            "titre": TITRES[type_],
            "datetime": etat.datetime.strftime("%d/%m/%Y %H:%M"),
            "source": {"histo": "historique", "prev": "prévisionnel"}[etat.source],
            "genere_le": datetime.now().strftime("%d/%m/%Y %H:%M"),
            "lignes": en_dict(etat.lignes),
            "alertes": alertes_d,
            "spof": en_dict(analyse.points_uniques_defaillance),
            "resume": {
                "nb_indisponibles": len(analyse.elements_indisponibles),
                "postes_non_alimentes": analyse.postes_non_alimentes,
                "nb_critiques": sum(a["niveau"] == "critique" for a in alertes_d),
                "nb_creees": sum(a["due_aux_consignations"] for a in alertes_d),
                "nb_spof": len(analyse.points_uniques_defaillance),
            },
        }
        return contenu, carte

    def generer(self, type_: str, date: datetime, consignations: list[Element], formats: list[str],
                carte_front_b64: str | None = None) -> dict[str, Any]:
        contenu, carte = self.contenu(type_, date, consignations)
        if carte_front_b64:  # capture de la carte envoyée par le front, prioritaire si valide
            try:
                carte = base64.b64decode(carte_front_b64.split(",")[-1], validate=True)
            except (binascii.Error, ValueError) as exc:
                raise ErreurApi("IMAGE_INVALIDE", "map_png_base64 n'est pas un PNG en base64") from exc
        self.dossier.mkdir(parents=True, exist_ok=True)
        base = f"rapport_{self.service.arrondir(date):%Y-%m-%dT%H}_{type_}_{secrets.token_hex(3)}"
        fichiers, avertissements = [], []
        docx_path = None
        for fmt in dict.fromkeys(formats):  # ordre conservé, sans doublon
            if fmt == "docx" or (fmt == "pdf" and docx_path is None):
                docx_path = self.dossier / f"{base}.docx"
                docx_path.write_bytes(construire_docx(contenu, carte))
                if fmt == "docx":
                    fichiers.append(docx_path)
            if fmt == "html":
                chemin = self.dossier / f"{base}.html"
                chemin.write_bytes(construire_html(contenu, carte))
                fichiers.append(chemin)
            if fmt == "pdf":
                pdf = _convertir_pdf(docx_path)
                if pdf:
                    fichiers.append(pdf)
                else:
                    avertissements.append("pdf indisponible : LibreOffice absent (utiliser le HTML imprimable)")
        return {"fichiers": [{"format": f.suffix[1:], "url": f"/reports/{f.name}", "taille_octets": f.stat().st_size}
                             for f in fichiers], "avertissements": avertissements}

    def chemin_rapport(self, nom: str) -> Path:
        if not NOM_FICHIER_SUR.match(nom):  # protège contre les chemins du type ../../
            raise ErreurApi("RAPPORT_INVALIDE", "Nom de rapport invalide", 400)
        chemin = self.dossier / nom
        if not chemin.exists():
            raise ErreurApi("RAPPORT_INTROUVABLE", "Rapport introuvable", 404)
        return chemin


def _convertir_pdf(docx: Path) -> Path | None:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return None
    with tempfile.TemporaryDirectory() as profil:
        subprocess.run([soffice, f"-env:UserInstallation=file://{profil}", "--headless", "--convert-to", "pdf",
                        "--outdir", str(docx.parent), str(docx)], check=False, capture_output=True, timeout=120)
    pdf = docx.with_suffix(".pdf")
    return pdf if pdf.exists() else None
