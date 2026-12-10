"""Génère le jeu de démonstration anonymisé (data/demo/reseau_demo.xlsx), publiable dans le dépôt.

Usage :
    uv run python scripts/make_demo_dataset.py
    uv run python scripts/import_data.py --demo        # puis l'importer
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.demo import anonymiser, ecrire_feuilles, lire_feuilles, noms_non_anonymes  # noqa: E402


def main() -> int:
    cfg = get_config()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--excel", default=cfg["paths"]["source_xlsx"])
    parser.add_argument("--sortie", default=cfg["paths"]["demo_xlsx"])
    parser.add_argument("--decalage", type=float, default=0.02, help="décalage max des coordonnées (degrés)")
    args = parser.parse_args()

    source = chemin(args.excel)
    if not source.exists():
        print(f"Fichier source introuvable : {source}")
        return 1
    debut = time.perf_counter()
    demo, renommage = anonymiser(lire_feuilles(source, cfg), cfg, args.decalage)
    suspects = noms_non_anonymes(demo, cfg)
    if suspects:  # sécurité : on n'écrit rien si un nom non anonymisé subsiste
        print(f"ARRÊT : {len(suspects)} nom(s) non anonymisé(s) subsistent. Rien n'a été écrit.")
        return 1
    ecrire_feuilles(demo, chemin(args.sortie), cfg)
    # La table de renommage n'est PAS affichée : elle révélerait les noms d'origine
    print(f"Jeu de démonstration écrit : {args.sortie} ({len(renommage)} renommage(s), "
          f"{time.perf_counter() - debut:.0f} s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
