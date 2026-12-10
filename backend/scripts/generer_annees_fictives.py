"""Génère les années fictives de démonstration dans la base historique, sans réimporter l'Excel.

2026 = copie de 2025 (état des lignes et transits), d'après ``timeline.annees_fictives`` de la
configuration. L'import de l'Excel (scripts/import_data.py) les régénère aussi.

Usage :
    uv run python scripts/generer_annees_fictives.py
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.annees_fictives import generer_annees_fictives  # noqa: E402
from backend.data.db import connecter  # noqa: E402


def main() -> int:
    cfg = get_config()
    base = chemin(cfg["paths"]["database_historique"])
    if not base.exists():
        print(f"Base historique absente : {base}. Lancer d'abord : uv run python scripts/import_data.py")
        return 1
    annees = cfg["timeline"].get("annees_fictives") or {}
    if not annees:
        print("Aucune année fictive configurée (timeline.annees_fictives).")
        return 0
    with connecter(base) as cx:
        for annee, copie in generer_annees_fictives(cx, annees).items():
            print(f"{annee} (copie de {annees[annee]}) : {copie['dispo']} disponibilités, "
                  f"{copie['transit']} transits -> {base}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
