"""Connexions SQLite et schémas des trois bases, versionnés par migrations SQL.

* ``principale`` (``data/htb.db``) : réseau de référence, prévisionnel 2027, planning, consignations manuelles ;
* ``historique`` (``data/historique.db``) : séries horaires du passé (2025) et transits ;
* ``simulation`` (``data/simulation.db``) : scénarios de catastrophe, trajets, réseau du mode simulation ;
* ``meteo`` (``data/meteo.db``) : météo horaire Open-Meteo de m-3 à j+5, tenue à jour par l'API.

Les fichiers ``migrations/<base>/NNN_description.sql`` sont appliqués dans l'ordre, une seule fois
chacun ; la table ``schema_version`` de chaque base mémorise ceux déjà appliqués. Pour faire évoluer
une base : ajouter un fichier ``NNN+1_....sql`` (ne jamais modifier une migration déjà appliquée).
"""

from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path

DOSSIER_MIGRATIONS = Path(__file__).with_name("migrations")
BASES = ("principale", "historique", "simulation", "bt", "meteo")

#: Tables rechargées à chaque import de l'Excel (consignation_manuelle n'en fait PAS partie)
TABLES_DONNEES = ("dispo", "transit", "evenement", "contrainte", "conso_semaine", "limite_reprise", "ligne", "poste")


def connecter(chemin: Path, lecture_seule: bool = False) -> sqlite3.Connection:
    """Ouvre la base. En lecture seule pour l'API (aucune écriture possible depuis le web)."""
    if lecture_seule:
        if not chemin.exists():
            raise FileNotFoundError(f"Base absente : {chemin}. Lancer : uv run python scripts/import_data.py")
        cx = sqlite3.connect(f"{chemin.resolve().as_uri()}?mode=ro", uri=True, check_same_thread=False)
    else:
        chemin.parent.mkdir(parents=True, exist_ok=True)
        cx = sqlite3.connect(chemin, check_same_thread=False)
        cx.execute("PRAGMA foreign_keys = ON")
    cx.row_factory = sqlite3.Row
    return cx


def migrations_disponibles(base: str = "principale") -> list[Path]:
    if base not in BASES:
        raise ValueError(f"Base inconnue : {base}")
    return sorted((DOSSIER_MIGRATIONS / base).glob("[0-9][0-9][0-9]_*.sql"))


def version_schema(cx: sqlite3.Connection) -> list[str]:
    """Migrations déjà appliquées (vide si la base est neuve)."""
    existe = cx.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'").fetchone()
    if not existe:
        return []
    return [r[0] for r in cx.execute("SELECT nom FROM schema_version ORDER BY nom")]


def appliquer_migrations(cx: sqlite3.Connection, base: str = "principale") -> list[str]:
    """Applique les migrations manquantes ; renvoie la liste de celles appliquées."""
    cx.execute("CREATE TABLE IF NOT EXISTS schema_version (nom TEXT PRIMARY KEY, applique_le TEXT NOT NULL)")
    deja = set(version_schema(cx))
    appliquees = []
    for fichier in migrations_disponibles(base):
        if fichier.name in deja:
            continue
        cx.executescript(fichier.read_text(encoding="utf-8"))
        maintenant = datetime.now().isoformat(timespec="seconds")
        cx.execute("INSERT INTO schema_version VALUES (?, ?)", (fichier.name, maintenant))
        cx.commit()
        appliquees.append(fichier.name)
    return appliquees


def creer_schema(cx: sqlite3.Connection, base: str = "principale") -> None:
    """Crée ou met à jour le schéma (alias de ``appliquer_migrations``)."""
    appliquer_migrations(cx, base)


def ouvrir_lecture(principale: Path, historique: Path | None = None) -> sqlite3.Connection:
    """Connexion en lecture seule à la base principale, avec la base historique rattachée.

    Deux vues temporaires masquent la séparation pour le reste du code :
    ``dispo_toutes`` (prévisionnel + historique) et ``transit_tous``.
    """
    cx = connecter(principale, lecture_seule=True)
    if historique is not None and historique.exists():
        cx.execute("ATTACH DATABASE ? AS histo", (f"{historique.resolve().as_uri()}?mode=ro",))
    preparer_vues_lecture(cx)
    return cx


def preparer_vues_lecture(cx: sqlite3.Connection) -> None:
    """Crée (si besoin) les vues temporaires ``dispo_toutes`` et ``transit_tous``.

    Elles réunissent la base principale et, si elle est rattachée sous le nom ``histo``, la base
    historique. Sans base historique, elles portent simplement sur la base principale.
    """
    if cx.execute("SELECT 1 FROM sqlite_temp_master WHERE type = 'view' AND name = 'dispo_toutes'").fetchone():
        return
    avec_histo = any(r[1] == "histo" for r in cx.execute("PRAGMA database_list"))
    union_dispo = " UNION ALL SELECT ts, ligne_id, source, valeur FROM histo.dispo" if avec_histo else ""
    union_transit = " UNION ALL SELECT ts, ligne_id, mw FROM histo.transit" if avec_histo else ""
    cx.execute(f"CREATE TEMP VIEW dispo_toutes AS SELECT ts, ligne_id, source, valeur FROM main.dispo{union_dispo}")
    cx.execute(f"CREATE TEMP VIEW transit_tous AS SELECT ts, ligne_id, mw FROM main.transit{union_transit}")


def ouvrir_lecture_config(cfg: dict) -> sqlite3.Connection:
    """``ouvrir_lecture`` avec les chemins de la configuration."""
    from ..config import chemin  # import local : db.py reste utilisable sans configuration

    historique = cfg["paths"].get("database_historique")
    return ouvrir_lecture(chemin(cfg["paths"]["database"]), chemin(historique) if historique else None)
