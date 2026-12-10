"""Chargement de la configuration : ``config/config.yaml`` puis ``config/config.local.yaml``.

Le fichier local (non versionné) est fusionné par-dessus le fichier versionné, clé par clé.
On peut pointer vers un autre dossier de configuration avec la variable ``HTB_CONFIG_DIR``.
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
SECTIONS_OBLIGATOIRES = ("paths", "excel", "network", "states", "secours", "alerts", "timeline", "api")


class ConfigError(ValueError):
    """Configuration invalide ou incomplète."""


def fusion_profonde(base: dict[str, Any], surcharge: dict[str, Any]) -> dict[str, Any]:
    """Fusionne ``surcharge`` dans une copie de ``base`` (les sous-dictionnaires sont fusionnés)."""
    resultat = dict(base)
    for cle, valeur in surcharge.items():
        if isinstance(valeur, dict) and isinstance(resultat.get(cle), dict):
            resultat[cle] = fusion_profonde(resultat[cle], valeur)
        else:
            resultat[cle] = valeur
    return resultat


def charger_config(dossier: Path | None = None) -> dict[str, Any]:
    """Lit et fusionne les fichiers de configuration, puis vérifie les sections obligatoires."""
    dossier = Path(dossier or os.environ.get("HTB_CONFIG_DIR", ROOT / "config"))
    cfg: dict[str, Any] = {}
    for nom in ("config.yaml", "config.local.yaml"):
        fichier = dossier / nom
        if fichier.exists():
            with fichier.open(encoding="utf-8") as f:
                cfg = fusion_profonde(cfg, yaml.safe_load(f) or {})
    manquantes = [s for s in SECTIONS_OBLIGATOIRES if s not in cfg]
    if manquantes:
        raise ConfigError(f"Sections manquantes dans la configuration : {manquantes}")
    return cfg


@lru_cache(maxsize=1)
def get_config() -> dict[str, Any]:
    """Configuration de l'application (chargée une seule fois)."""
    return charger_config()


def chemin(relatif: str | Path) -> Path:
    """Chemin absolu à partir d'un chemin de la configuration (relatif à la racine du dépôt)."""
    p = Path(relatif)
    return p if p.is_absolute() else ROOT / p
