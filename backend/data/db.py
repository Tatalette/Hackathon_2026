"""Connexion SQLite et schéma de la base (cf. docs/conception.md §2)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS poste (
    id           TEXT PRIMARY KEY,
    lat          REAL,
    lon          REAL,
    coord_approx INTEGER NOT NULL DEFAULT 0,
    is_source    INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ligne (
    id         TEXT PRIMARY KEY,
    poste_a    TEXT NOT NULL REFERENCES poste(id),
    poste_b    TEXT NOT NULL REFERENCES poste(id),
    circuit    TEXT,
    liaison    TEXT NOT NULL,
    tension_kv INTEGER NOT NULL DEFAULT 90
);
CREATE TABLE IF NOT EXISTS dispo (
    ts       TEXT NOT NULL,
    ligne_id TEXT NOT NULL REFERENCES ligne(id),
    source   TEXT NOT NULL CHECK (source IN ('histo', 'prev')),
    valeur   INTEGER NOT NULL,
    PRIMARY KEY (source, ts, ligne_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS transit (
    ts       TEXT NOT NULL,
    ligne_id TEXT NOT NULL REFERENCES ligne(id),
    mw       REAL NOT NULL,
    PRIMARY KEY (ts, ligne_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS evenement (
    id       INTEGER PRIMARY KEY,
    ligne_id TEXT NOT NULL REFERENCES ligne(id),
    debut    TEXT NOT NULL,
    fin      TEXT NOT NULL,
    duree_h  INTEGER NOT NULL,
    coherent INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS contrainte (
    ligne_id TEXT NOT NULL REFERENCES ligne(id),
    numero   INTEGER NOT NULL,
    texte    TEXT NOT NULL,
    PRIMARY KEY (ligne_id, numero)
);
CREATE TABLE IF NOT EXISTS conso_semaine (
    poste_id TEXT NOT NULL REFERENCES poste(id),
    semaine  INTEGER NOT NULL CHECK (semaine BETWEEN 1 AND 53),
    mw       REAL NOT NULL,
    PRIMARY KEY (poste_id, semaine)
);
CREATE TABLE IF NOT EXISTS limite_reprise (
    poste_id TEXT NOT NULL REFERENCES poste(id),
    saison   TEXT NOT NULL CHECK (saison IN ('hiver', 'ete')),
    mw       REAL,
    PRIMARY KEY (poste_id, saison)
);
CREATE TABLE IF NOT EXISTS import_log (
    id      INTEGER PRIMARY KEY,
    run_at  TEXT NOT NULL,
    fichier TEXT NOT NULL,
    sha256  TEXT NOT NULL,
    niveau  TEXT NOT NULL,
    message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evenement_periode ON evenement(debut, fin);
"""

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


def creer_schema(cx: sqlite3.Connection) -> None:
    cx.executescript(SCHEMA)
