"""Accès en écriture à la base de simulation (scénarios, ouvrages perdus, résultats, trajets).

C'est la seule base dans laquelle l'API écrit. Les écritures sont sérialisées par un verrou
(SQLite n'accepte qu'un écrivain à la fois) et toutes les requêtes sont paramétrées.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Callable
from functools import cached_property
from typing import Any

from .db import appliquer_migrations


class SimulationRepository:
    def __init__(self, connexion: Callable[[], sqlite3.Connection]):
        self._connexion = connexion
        self._verrou = threading.Lock()

    @cached_property
    def cx(self) -> sqlite3.Connection:
        cx = self._connexion()
        cx.execute("PRAGMA foreign_keys = ON")
        appliquer_migrations(cx, "simulation")
        return cx

    def _lignes(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        return [dict(r) for r in self.cx.execute(sql, params)]

    # --- Scénarios -----------------------------------------------------------------------
    def enregistrer_scenario(self, scenario: dict[str, Any], ouvrages: list[dict[str, Any]],
                             resume: dict[str, Any], analyse: dict[str, Any], trajets: list[dict[str, Any]]) -> int:
        """Écrit un scénario complet en une transaction ; renvoie son identifiant."""
        with self._verrou, self.cx:
            cur = self.cx.execute(
                "INSERT INTO scenario(nom, type, date_heure, centre_lat, centre_lon, rayon_km, intensite, "
                "mode_meteo, auteur) VALUES (:nom, :type, :date_heure, :centre_lat, :centre_lon, :rayon_km, "
                ":intensite, :mode_meteo, :auteur)", scenario)
            sid = cur.lastrowid
            self.cx.executemany(
                "INSERT INTO scenario_ouvrage(scenario_id, element_type, element_id, raison, valeur) "
                "VALUES (?, ?, ?, ?, ?)",
                [(sid, o["element_type"], o["element_id"], o["raison"], o["valeur"]) for o in ouvrages])
            self.cx.execute("INSERT INTO scenario_resultat(scenario_id, resume_json, analyse_json) VALUES (?, ?, ?)",
                            (sid, json.dumps(resume, ensure_ascii=False), json.dumps(analyse, ensure_ascii=False)))
            self.cx.executemany(
                "INSERT INTO trajet(scenario_id, poste_id, depart, distance_km, duree_min, zone_sinistree, source) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                [(sid, t["poste_id"], t["depart"], t["distance_km"], t["duree_min"], int(t["zone_sinistree"]),
                  t["source"]) for t in trajets])
        return sid

    def lister_scenarios(self, limite: int = 50) -> list[dict[str, Any]]:
        return self._lignes("SELECT * FROM v_scenarios ORDER BY id DESC LIMIT ?", (limite,))

    def lire_scenario(self, sid: int) -> dict[str, Any] | None:
        lignes = self._lignes("SELECT * FROM scenario WHERE id = ?", (sid,))
        if not lignes:
            return None
        resultat = self._lignes("SELECT * FROM scenario_resultat WHERE scenario_id = ?", (sid,))
        return {
            "scenario": lignes[0],
            "ouvrages_perdus": self._lignes("SELECT element_type, element_id, raison, valeur FROM scenario_ouvrage "
                                            "WHERE scenario_id = ? ORDER BY element_type, element_id", (sid,)),
            "resume": json.loads(resultat[0]["resume_json"]) if resultat else None,
            "analyse": json.loads(resultat[0]["analyse_json"]) if resultat else None,
            "trajets": self._lignes("SELECT poste_id, depart, distance_km, duree_min, zone_sinistree, source "
                                    "FROM trajet WHERE scenario_id = ? ORDER BY duree_min DESC", (sid,)),
        }

    def supprimer_scenario(self, sid: int) -> bool:
        with self._verrou, self.cx:
            return self.cx.execute("DELETE FROM scenario WHERE id = ?", (sid,)).rowcount > 0

