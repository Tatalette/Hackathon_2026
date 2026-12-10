"""Connexion SQLite et schéma de la base, versionné par migrations SQL.

Les fichiers ``migrations/NNN_description.sql`` sont appliqués dans l'ordre, une seule fois
chacun ; la table ``schema_version`` mémorise ceux déjà appliqués. Pour faire évoluer la base :
ajouter un fichier ``004_....sql`` (ne jamais modifier une migration déjà appliquée).
"""

from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path

DOSSIER_MIGRATIONS = Path(__file__).with_name("migrations")

#: Tables rechargées à chaque import de l'Excel (consignation_manuelle n'en fait PAS partie)
TABLES_DONNEES = ("dispo", "transit", "evenement", "contrainte", "conso_semaine", "limite_reprise", "ligne", "poste")


def connecter(chemin: Path, lecture_seule: bool = False) -> sqlite3.Connection:
    """Ouvre la base. En lecture seule pour l'API (aucune écriture possible depuis le web)."""
    if lecture_seule:
        if not chemin.exists():
            raise FileNotFoundError(f"Base absente : {chemin}. Lancer : uv run python scripts/import_data.py")
        cx = sqlite3.connect(f"file:{chemin}?mode=ro", uri=True, check_same_thread=False)
    else:
        chemin.parent.mkdir(parents=True, exist_ok=True)
        cx = sqlite3.connect(chemin)
        cx.execute("PRAGMA foreign_keys = ON")
    cx.row_factory = sqlite3.Row
    return cx


def migrations_disponibles() -> list[Path]:
    return sorted(DOSSIER_MIGRATIONS.glob("[0-9][0-9][0-9]_*.sql"))


def version_schema(cx: sqlite3.Connection) -> list[str]:
    """Migrations déjà appliquées (vide si la base est neuve)."""
    existe = cx.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'").fetchone()
    if not existe:
        return []
    return [r[0] for r in cx.execute("SELECT nom FROM schema_version ORDER BY nom")]


def appliquer_migrations(cx: sqlite3.Connection) -> list[str]:
    """Applique les migrations manquantes ; renvoie la liste de celles appliquées."""
    cx.execute("CREATE TABLE IF NOT EXISTS schema_version (nom TEXT PRIMARY KEY, applique_le TEXT NOT NULL)")
    deja = set(version_schema(cx))
    appliquees = []
    for fichier in migrations_disponibles():
        if fichier.name in deja:
            continue
        cx.executescript(fichier.read_text(encoding="utf-8"))
        maintenant = datetime.now().isoformat(timespec="seconds")
        cx.execute("INSERT INTO schema_version VALUES (?, ?)", (fichier.name, maintenant))
        cx.commit()
        appliquees.append(fichier.name)
    return appliquees


def creer_schema(cx: sqlite3.Connection) -> None:
    """Crée ou met à jour le schéma (alias historique de ``appliquer_migrations``)."""
    appliquer_migrations(cx)
