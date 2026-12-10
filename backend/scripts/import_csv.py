"""Réimporte des CSV modifiés dans la base, après validation (rien n'est écrit en cas d'erreur).

Usage :
    uv run python scripts/import_csv.py data/csv/contrainte.csv          # le nom du fichier = la table
    uv run python scripts/import_csv.py data/csv/poste.csv --verifier    # contrôle seulement
    uv run python scripts/import_csv.py --tous                           # tous les CSV de data/csv/

Attention : un nouvel import de l'Excel (import_data.py) écrase ces tables, sauf consignation_manuelle.
Pour conserver vos corrections : uv run python scripts/import_data.py --appliquer-csv
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.csv_io import importer, regles  # noqa: E402
from backend.data.db import appliquer_migrations, connecter  # noqa: E402


def importer_fichiers(cx, fichiers: list[Path], verifier: bool) -> int:
    code = 0
    for fichier in fichiers:
        table = fichier.stem
        nb, erreurs = importer(cx, table, fichier, simulation=verifier)
        if erreurs:
            code = 1
            print(f"REFUSÉ  {fichier.name} ({len(erreurs)} erreur(s)) :")
            for e in erreurs[:20]:
                print(f"   - {e}")
            if len(erreurs) > 20:
                print(f"   ... et {len(erreurs) - 20} autre(s)")
        else:
            print(f"{'VALIDE ' if verifier else 'IMPORTÉ'} {fichier.name} : {nb} ligne(s)")
    return code


def main() -> int:
    cfg = get_config()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("fichiers", nargs="*", type=Path)
    parser.add_argument("--tous", action="store_true", help="importer tous les CSV modifiables du dossier CSV")
    parser.add_argument("--verifier", action="store_true", help="valider sans écrire")
    args = parser.parse_args()
    with connecter(chemin(cfg["paths"]["database"])) as cx:
        appliquer_migrations(cx)
        fichiers = list(args.fichiers)
        if args.tous:
            dossier = chemin(cfg["paths"].get("csv_dir", "data/csv"))
            fichiers += [dossier / f"{t}.csv" for t in regles(cx) if (dossier / f"{t}.csv").exists()]
        if not fichiers:
            parser.error("indiquer un fichier CSV ou --tous")
        return importer_fichiers(cx, fichiers, args.verifier)


if __name__ == "__main__":
    raise SystemExit(main())
