"""Exporte les tables modifiables de la base en CSV (séparateur ';', ouverture directe dans Excel).

Usage :
    uv run python scripts/export_csv.py                      # toutes les tables -> data/csv/
    uv run python scripts/export_csv.py --tables poste contrainte
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.csv_io import exporter  # noqa: E402
from backend.data.db import appliquer_migrations, connecter  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--tables", nargs="*", help="tables à exporter (défaut : toutes)")
    parser.add_argument("--dossier", default=get_config()["paths"].get("csv_dir", "data/csv"))
    args = parser.parse_args()
    with connecter(chemin(get_config()["paths"]["database"])) as cx:
        appliquer_migrations(cx)
        for fichier in exporter(cx, chemin(args.dossier), args.tables):
            print(f"Exporté : {fichier}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
