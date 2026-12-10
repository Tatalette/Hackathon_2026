"""Importe le fichier Excel de référence dans la base SQLite (recrée toutes les données).

Usage :
    uv run python scripts/import_data.py                 # fichier de config/config.yaml
    uv run python scripts/import_data.py --excel autre.xlsx
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.annees_fictives import generer_annees_fictives  # noqa: E402
from backend.data.csv_io import regles  # noqa: E402
from backend.data.db import connecter  # noqa: E402
from backend.data.importer import charger_base, lire_excel, sha256_fichier  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_csv import importer_fichiers  # noqa: E402


def main() -> int:
    cfg = get_config()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--excel", default=cfg["paths"]["source_xlsx"])
    parser.add_argument("--base", default=cfg["paths"]["database"])
    parser.add_argument("--demo", action="store_true", help="importer le jeu de démonstration anonymisé")
    parser.add_argument("--appliquer-csv", action="store_true",
                        help="réappliquer ensuite les corrections de data/csv/ (scripts/import_csv.py --tous)")
    args = parser.parse_args()
    if args.demo:
        args.excel = cfg["paths"]["demo_xlsx"]

    fichier, base = chemin(args.excel), chemin(args.base)
    if not fichier.exists():
        print(f"Fichier introuvable : {fichier}\nDéposer l'Excel des coachs dans data/raw/ (voir README).")
        return 1
    debut = time.perf_counter()
    donnees = lire_excel(fichier, cfg)
    base_histo = chemin(cfg["paths"]["database_historique"])
    with connecter(base) as cx, connecter(base_histo) as cx_histo:
        charger_base(cx, donnees, fichier.name, sha256_fichier(fichier), cx_histo)
        fictives = generer_annees_fictives(cx_histo, cfg["timeline"].get("annees_fictives") or {})
    print(f"Historique 2025 -> {base_histo}")
    for annee, copie in fictives.items():
        print(f"Année fictive {annee} (copie) : {copie['dispo']} disponibilités, {copie['transit']} transits")
    print(f"Import terminé en {time.perf_counter() - debut:.1f} s -> {base}")
    for niveau, message in donnees.journal:
        print(f"  [{niveau}] {message}")
    if args.appliquer_csv:
        dossier = chemin(cfg["paths"].get("csv_dir", "data/csv"))
        with connecter(base) as cx:
            fichiers = [dossier / f"{t}.csv" for t in regles(cx) if (dossier / f"{t}.csv").exists()]
            print(f"Corrections CSV : {len(fichiers)} fichier(s)")
            return importer_fichiers(cx, fichiers, verifier=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
