"""Génère la base HTA fictive (data/bt.db) sous les postes HTB de data/htb.db, tensions calculées.

Usage :
    uv run python scripts/generate_hta.py
    uv run python scripts/generate_hta.py --debut 2027-01-15 --jours 3
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.data.generate_bt import DEBUT, JOURS, peupler_base  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--debut", type=datetime.fromisoformat, default=DEBUT, help="début des états horaires")
    parser.add_argument("--jours", type=int, default=JOURS, help="nombre de jours d'états horaires")
    args = parser.parse_args()
    try:
        peupler_base(debut=args.debut, jours=args.jours)
    except FileNotFoundError as e:
        print(e)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
