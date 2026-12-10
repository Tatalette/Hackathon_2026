"""Lecture des paramètres électriques des lignes (``config/lignes_parametres_fictifs.csv``).

Format : CSV avec au moins les colonnes ``ligne_id, reactance_pu, capacite_mw`` ; les lignes
commençant par ``#`` sont des commentaires. Les valeurs fournies sont FICTIVES (voir
``scripts/generate_line_params.py``) : remplacer le fichier par des valeurs réelles si besoin.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd


def charger_parametres_lignes(chemin_csv: Path) -> dict[str, tuple[float, float]]:
    """``{ligne_id: (reactance_pu, capacite_mw)}``."""
    if not chemin_csv.exists():
        raise FileNotFoundError(f"{chemin_csv} introuvable : lancer scripts/generate_line_params.py")
    df = pd.read_csv(chemin_csv, comment="#")
    manquantes = {"ligne_id", "reactance_pu", "capacite_mw"} - set(df.columns)
    if manquantes:
        raise ValueError(f"{chemin_csv} : colonnes manquantes {sorted(manquantes)}")
    if (df["reactance_pu"] <= 0).any() or (df["capacite_mw"] <= 0).any():
        raise ValueError(f"{chemin_csv} : réactances et capacités doivent être strictement positives")
    return {r.ligne_id: (float(r.reactance_pu), float(r.capacite_mw)) for r in df.itertuples()}
