"""Requêtes sur la base HTA (moyenne tension, 20 kV). Toutes paramétrées."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from datetime import datetime
from functools import cached_property
from typing import Any


class BTRepository:

    def __init__(self, connexion: sqlite3.Connection | Callable[[], sqlite3.Connection]):
        self._connexion = connexion

    @cached_property
    def cx(self) -> sqlite3.Connection:
        if isinstance(self._connexion, sqlite3.Connection):
            return self._connexion
        return self._connexion()

    def _rows(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        return [dict(r) for r in self.cx.execute(sql, params)]

    def stats(self) -> dict[str, int]:
        return {
            "postes_hta": self.cx.execute("SELECT COUNT(*) FROM poste_hta").fetchone()[0],
            "departs": self.cx.execute("SELECT COUNT(*) FROM depart_hta").fetchone()[0],
            "lignes": self.cx.execute("SELECT COUNT(*) FROM ligne_hta").fetchone()[0],
            "postes_distribution": self.cx.execute("SELECT COUNT(*) FROM poste_distribution").fetchone()[0],
            "incidents": self.cx.execute("SELECT COUNT(*) FROM incident_hta").fetchone()[0],
        }

    def postes_hta(self, poste_htb: str | None = None) -> list[dict[str, Any]]:
        if poste_htb:
            return self._rows("SELECT * FROM poste_hta WHERE poste_htb_id = ? ORDER BY id", (poste_htb,))
        return self._rows("SELECT * FROM poste_hta ORDER BY id")

    def departs(self, poste_hta_id: str | None = None) -> list[dict[str, Any]]:
        if poste_hta_id:
            return self._rows("SELECT * FROM depart_hta WHERE poste_hta_id = ? ORDER BY id", (poste_hta_id,))
        return self._rows("SELECT * FROM depart_hta ORDER BY id")

    def lignes(self, depart_id: str | None = None) -> list[dict[str, Any]]:
        if depart_id:
            return self._rows("SELECT * FROM ligne_hta WHERE depart_id = ? ORDER BY id", (depart_id,))
        return self._rows("SELECT * FROM ligne_hta ORDER BY id")

    def postes_distribution(self, ligne_id: str | None = None) -> list[dict[str, Any]]:
        if ligne_id:
            return self._rows("SELECT * FROM poste_distribution WHERE ligne_id = ? ORDER BY id", (ligne_id,))
        return self._rows("SELECT * FROM poste_distribution ORDER BY id")

    def etat_a(self, date: datetime) -> list[dict[str, Any]]:
        ts = date.strftime("%Y-%m-%dT%H:%M")
        return self._rows("SELECT * FROM etat_ligne_hta WHERE ts = ?", (ts,))

    def incidents(self, debut: datetime | None = None, fin: datetime | None = None) -> list[dict[str, Any]]:
        d = debut.strftime("%Y-%m-%dT%H:%M") if debut else "0000"
        f = fin.strftime("%Y-%m-%dT%H:%M") if fin else "9999"
        return self._rows(
            "SELECT * FROM incident_hta WHERE (fin IS NULL OR fin >= ?) AND debut <= ? ORDER BY debut",
            (d, f),
        )

    def incidents_par_cause(self) -> list[dict[str, Any]]:
        return self._rows(
            "SELECT cause, COUNT(*) AS nb, SUM(clients_coupes) AS total_clients_coupes, "
            "ROUND(AVG(duree_min), 1) AS duree_moyenne_min "
            "FROM incident_hta GROUP BY cause ORDER BY nb DESC"
        )

    def lignes_critiques(self, seuil_charge_pct: float = 80) -> list[dict[str, Any]]:
        return self._rows(
            "SELECT ligne_id, ROUND(AVG(charge_pct), 1) AS charge_moy, "
            "ROUND(MAX(charge_pct), 1) AS charge_max, COUNT(*) AS nb_heures_sur_seuil "
            "FROM etat_ligne_hta WHERE charge_pct >= ? "
            "GROUP BY ligne_id ORDER BY charge_max DESC",
            (seuil_charge_pct,),
        )
