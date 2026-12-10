"""Crée la base ou la met à jour en appliquant les migrations SQL manquantes (sans toucher aux données).

Usage :
    uv run python scripts/init_db.py            # applique les migrations
    uv run python scripts/init_db.py --statut   # affiche les migrations appliquées / en attente
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.db import appliquer_migrations, connecter, migrations_disponibles, version_schema  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--statut", action="store_true", help="afficher l'état des migrations")
    args = parser.parse_args()
    base = chemin(get_config()["paths"]["database"])
    with connecter(base) as cx:
        if args.statut:
            faites = set(version_schema(cx))
            for f in migrations_disponibles():
                print(f"{'[x]' if f.name in faites else '[ ]'} {f.name}")
            return 0
        appliquees = appliquer_migrations(cx)
    print(f"Base : {base}")
    print("Migrations appliquées : " + (", ".join(appliquees) if appliquees else "aucune (base à jour)"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
