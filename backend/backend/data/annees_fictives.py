"""Années fictives de démonstration : copie heure pour heure d'une année de la série historique.

Pour la présentation, 2026 reprend l'état des lignes (disponibilités) et les transits de 2025.
Les lignes copiées restent dans la base historique (``data/historique.db``, non versionnée) et sont
servies comme le reste de la série « histo ». Elles sont refaites après chaque import de l'Excel,
qui recharge la base historique.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Mapping
from datetime import datetime

FMT_SQL = "%Y-%m-%dT%H:%M:%S"


def _bornes(annee: int) -> tuple[str, str]:
    return f"{annee}-01-01T00:00:00", f"{annee + 1}-01-01T00:00:00"


def dupliquer_annee(cx: sqlite3.Connection, depuis: int, vers: int) -> dict[str, int]:
    """Remplace l'année ``vers`` par une copie de l'année ``depuis`` (disponibilités et transits).

    Chaque heure est décalée d'autant d'années ; une date qui n'existe pas dans l'année cible
    (29 février) est ignorée. Renvoie le nombre de lignes copiées par table.
    """
    if depuis == vers:
        raise ValueError("l'année copiée et l'année cible doivent différer")
    decalage = f"{vers - depuis:+d} years"
    copie: dict[str, int] = {}
    with cx:
        for table, colonnes in (("dispo", "ligne_id, source, valeur"), ("transit", "ligne_id, mw")):
            cx.execute(f"DELETE FROM {table} WHERE ts >= ? AND ts < ?", _bornes(vers))  # noqa: S608 - tables internes
            cur = cx.execute(
                f"INSERT OR IGNORE INTO {table} (ts, {colonnes}) "  # noqa: S608 - tables internes
                f"SELECT strftime('{FMT_SQL}', ts, ?), {colonnes} FROM {table} WHERE ts >= ? AND ts < ? "
                f"AND strftime('%Y', ts, ?) = ?",
                (decalage, *_bornes(depuis), decalage, str(vers)))
            copie[table] = cur.rowcount
        cx.execute("INSERT INTO import_log (run_at, fichier, sha256, message) VALUES (?, ?, ?, ?)",
                   (datetime.now().isoformat(timespec="seconds"), "", "",
                    f"Année fictive {vers} : copie de {depuis} ({copie['dispo']} disponibilités, "
                    f"{copie['transit']} transits)"))
    return copie


def generer_annees_fictives(cx: sqlite3.Connection, annees: Mapping[int, int]) -> dict[int, dict[str, int]]:
    """Génère chaque année fictive ``{cible: annee_copiee}`` de la configuration."""
    return {int(vers): dupliquer_annee(cx, int(depuis), int(vers)) for vers, depuis in annees.items()}
