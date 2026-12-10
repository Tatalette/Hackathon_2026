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
from backend.data.db import connecter  # noqa: E402
from backend.data.importer import charger_base, lire_excel, sha256_fichier  # noqa: E402


def main() -> int:
    cfg = get_config()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--excel", default=cfg["paths"]["source_xlsx"])
    parser.add_argument("--base", default=cfg["paths"]["database"])
    args = parser.parse_args()

    fichier, base = chemin(args.excel), chemin(args.base)
    if not fichier.exists():
        print(f"Fichier introuvable : {fichier}\nDéposer l'Excel des coachs dans data/raw/ (voir README).")
        return 1
    debut = time.perf_counter()
    donnees = lire_excel(fichier, cfg)
    with connecter(base) as cx:
        charger_base(cx, donnees, fichier.name, sha256_fichier(fichier))
    print(f"Import terminé en {time.perf_counter() - debut:.1f} s -> {base}")
    for niveau, message in donnees.journal:
        print(f"  [{niveau}] {message}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
