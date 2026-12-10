"""Crée le schéma de la base SQLite (sans données).

Usage : uv run python scripts/init_db.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.db import connecter, creer_schema  # noqa: E402


def main() -> int:
    base = chemin(get_config()["paths"]["database"])
    with connecter(base) as cx:
        creer_schema(cx)
    print(f"Schéma créé : {base}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
