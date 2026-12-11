"""Gestion des instantanés (snapshots) du réseau et comparaison multicritère."""

from __future__ import annotations

import json
import secrets
from pathlib import Path
from typing import Any

from fastapi.responses import Response

from ...core.models import Element, en_dict
from ...data.simulation_repo import SimulationRepository
from ..errors import ErreurApi
from .reseau import ServiceReseau

FORMATS_MIME = {
    "json": "application/json", "csv": "text/csv",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "html": "text/html",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pdf": "application/pdf",
}


class ServiceInstantanes:
    def __init__(self, service: ServiceReseau, depot: SimulationRepository):
        self.service = service
        self.depot = depot

    def capturer(self, date_str: str, consignations: list[Element],
                 label: str = "", auteur: str = "") -> dict[str, Any]:
        from datetime import datetime
        date = self.service.arrondir(datetime.fromisoformat(date_str))
        resultat = self.service.simulation(date, consignations)
        consig_json = json.dumps(en_dict(consignations), ensure_ascii=False)
        etat_json = json.dumps(resultat, ensure_ascii=False)
        iid = self.depot.enregistrer_instantane(date.isoformat(), consig_json, etat_json, label, auteur)
        return {"id": iid, "label": label, "date_heure": date.isoformat(), "auteur": auteur}

    def lister(self, limite: int = 100) -> list[dict[str, Any]]:
        return self.depot.lister_instantanes(limite)

    def lire(self, iid: int) -> dict[str, Any]:
        row = self.depot.lire_instantane(iid)
        if not row:
            raise ErreurApi("INSTANTANE_INTROUVABLE", f"Instantané {iid} introuvable", 404)
        return row

    def supprimer(self, iid: int) -> None:
        if not self.depot.supprimer_instantane(iid):
            raise ErreurApi("INSTANTANE_INTROUVABLE", f"Instantané {iid} introuvable", 404)

    def comparer(self, id_a: int, id_b: int) -> dict[str, Any]:
        a = self.lire(id_a)
        b = self.lire(id_b)
        ea, eb = a["etat"], b["etat"]
        return {
            "a": {"id": id_a, "label": a["label"], "date_heure": a["date_heure"]},
            "b": {"id": id_b, "label": b["label"], "date_heure": b["date_heure"]},
            **_comparer_multicritere(ea, eb),
        }


    def exporter(self, id_a: int, id_b: int, fmt: str) -> Response:
        from ...reports.builders.compare_export import (
            exporter_csv,
            exporter_docx,
            exporter_html,
            exporter_json,
            exporter_xlsx,
        )

        donnees = self.comparer(id_a, id_b)
        builders = {"json": exporter_json, "csv": exporter_csv, "xlsx": exporter_xlsx,
                     "html": exporter_html, "docx": exporter_docx}
        builder = builders.get(fmt)
        if not builder:
            if fmt == "pdf":
                return self._exporter_pdf(donnees)
            raise ErreurApi("FORMAT_INCONNU", f"Format inconnu : {fmt}", 400)
        contenu = builder(donnees)
        nom = f"comparaison_{id_a}_{id_b}_{secrets.token_hex(3)}.{fmt}"
        return Response(content=contenu, media_type=FORMATS_MIME[fmt],
                        headers={"Content-Disposition": f'attachment; filename="{nom}"'})

    def _exporter_pdf(self, donnees: dict[str, Any]) -> Response:
        import shutil
        import subprocess
        import tempfile

        from ...reports.builders.compare_export import exporter_docx

        soffice = shutil.which("soffice") or shutil.which("libreoffice")
        if not soffice:
            raise ErreurApi("PDF_INDISPONIBLE", "LibreOffice absent, conversion PDF impossible", 501)
        docx_bytes = exporter_docx(donnees)
        with tempfile.TemporaryDirectory() as tmpdir:
            docx_path = Path(tmpdir) / "compare.docx"
            docx_path.write_bytes(docx_bytes)
            subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", tmpdir, str(docx_path)],
                           check=False, capture_output=True, timeout=120)
            pdf_path = Path(tmpdir) / "compare.pdf"
            if not pdf_path.exists():
                raise ErreurApi("PDF_ECHEC", "Conversion PDF échouée", 500)
            nom = f"comparaison_{secrets.token_hex(3)}.pdf"
            return Response(content=pdf_path.read_bytes(), media_type=FORMATS_MIME["pdf"],
                            headers={"Content-Disposition": f'attachment; filename="{nom}"'})


def _comparer_multicritere(ea: dict, eb: dict) -> dict[str, Any]:
    """Comparaison multicritère entre deux résultats de simulation() sérialisés."""
    # --- Lignes ---
    lignes_a = {lg["id"]: lg for lg in ea["etat"]["lignes"]}
    lignes_b = {lg["id"]: lg for lg in eb["etat"]["lignes"]}
    tous_ids = sorted(set(lignes_a) | set(lignes_b))
    lignes_changees = []
    for lid in tous_ids:
        la, lb = lignes_a.get(lid), lignes_b.get(lid)
        ea_val = la["etat"] if la else None
        eb_val = lb["etat"] if lb else None
        if ea_val != eb_val:
            lignes_changees.append({"id": lid, "etat_a": ea_val, "etat_b": eb_val})

    # --- Postes ---
    postes_a = {p["id"]: p for p in ea["etat"]["postes"]}
    postes_b = {p["id"]: p for p in eb["etat"]["postes"]}
    tous_postes = sorted(set(postes_a) | set(postes_b))
    postes_changes = []
    for pid in tous_postes:
        pa, pb = postes_a.get(pid), postes_b.get(pid)
        sa = pa["statut"] if pa else None
        sb = pb["statut"] if pb else None
        if sa != sb:
            postes_changes.append({"id": pid, "statut_a": sa, "statut_b": sb})

    # --- N-1 ---
    n1_a, n1_b = ea.get("n1", {}), eb.get("n1", {})
    postes_non_alim_a = set(n1_a.get("postes_non_alimentes", []))
    postes_non_alim_b = set(n1_b.get("postes_non_alimentes", []))
    spof_a = {p["liaison"] for p in n1_a.get("points_uniques_defaillance", [])}
    spof_b = {p["liaison"] for p in n1_b.get("points_uniques_defaillance", [])}

    # --- Alertes ---
    alertes_a = {a["id"]: a for a in ea.get("alertes", [])}
    alertes_b = {a["id"]: a for a in eb.get("alertes", [])}
    alertes_nouvelles = [alertes_b[k] for k in alertes_b if k not in alertes_a]
    alertes_levees = [alertes_a[k] for k in alertes_a if k not in alertes_b]

    # --- Secours ---
    secours_a = {s["id"]: s for s in ea.get("secours", [])}
    secours_b = {s["id"]: s for s in eb.get("secours", [])}
    secours_changes = []
    for sid in sorted(set(secours_a) | set(secours_b)):
        sa_sec, sb_sec = secours_a.get(sid), secours_b.get(sid)
        stat_a = sa_sec["secours"] if sa_sec else None
        stat_b = sb_sec["secours"] if sb_sec else None
        if stat_a != stat_b:
            secours_changes.append({"id": sid, "secours_a": stat_a, "secours_b": stat_b})

    # --- Résumé ---
    nb_indispo_a = len(n1_a.get("elements_indisponibles", []))
    nb_indispo_b = len(n1_b.get("elements_indisponibles", []))
    nb_crit_a = sum(1 for a in ea.get("alertes", []) if a.get("niveau") == "critique")
    nb_crit_b = sum(1 for a in eb.get("alertes", []) if a.get("niveau") == "critique")

    return {
        "resume": {
            "nb_lignes_changees": len(lignes_changees),
            "nb_postes_changes": len(postes_changes),
            "nb_alertes_nouvelles": len(alertes_nouvelles),
            "nb_alertes_levees": len(alertes_levees),
            "nb_indisponibles": {"a": nb_indispo_a, "b": nb_indispo_b},
            "nb_postes_non_alimentes": {"a": len(postes_non_alim_a), "b": len(postes_non_alim_b)},
            "nb_critiques": {"a": nb_crit_a, "b": nb_crit_b},
            "nb_spof": {"a": len(spof_a), "b": len(spof_b)},
        },
        "lignes_changees": lignes_changees,
        "postes_changes": postes_changes,
        "alertes_nouvelles": alertes_nouvelles,
        "alertes_levees": alertes_levees,
        "secours_changes": secours_changes,
        "spof": {"a_seulement": sorted(spof_a - spof_b), "b_seulement": sorted(spof_b - spof_a)},
    }
