"""Accès en écriture à la base de simulation (scénarios, ouvrages perdus, résultats, trajets, et
réseau HTB modifié dans le mode simulation de l'interface).

C'est la seule base dans laquelle l'API écrit. Les écritures sont sérialisées par un verrou
(SQLite n'accepte qu'un écrivain à la fois) et toutes les requêtes sont paramétrées.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Callable
from datetime import datetime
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


    # --- Réseau du mode simulation ---------------------------------------------------------
    def lire_reseau(self) -> dict[str, Any] | None:
        """Réseau simulé enregistré, ou ``None`` s'il n'a jamais été enregistré (ou a été effacé)."""
        maj = self._lignes("SELECT enregistre_le FROM sim_reseau_maj WHERE id = 1")
        if not maj:
            return None
        postes = self._lignes("SELECT id, nom AS name, lon, lat, is_source FROM sim_poste ORDER BY ordre")
        lignes = self._lignes("SELECT id, poste_a, poste_b, hors_service, origine_json FROM sim_ligne ORDER BY ordre")
        groupes = self._lignes("SELECT donnees_json FROM sim_groupe ORDER BY ordre")
        return {
            "postes": [{**p, "is_source": bool(p["is_source"])} for p in postes],
            "lignes": [{"id": lg["id"], "poste_a": lg["poste_a"], "poste_b": lg["poste_b"],
                        "hors_service": None if lg["hors_service"] is None else bool(lg["hors_service"]),
                        "origine": json.loads(lg["origine_json"]) if lg["origine_json"] else None}
                       for lg in lignes],
            "groupes": [json.loads(g["donnees_json"]) for g in groupes],
            "enregistre_le": maj[0]["enregistre_le"],
        }

    def enregistrer_reseau(self, postes: list[dict[str, Any]], lignes: list[dict[str, Any]],
                           groupes: list[dict[str, Any]] = ()) -> str:
        """Remplace le réseau simulé enregistré, en une transaction ; renvoie la date d'enregistrement."""
        quand = datetime.now().isoformat(timespec="seconds")
        with self._verrou, self.cx:
            self.cx.execute("DELETE FROM sim_groupe")
            self.cx.execute("DELETE FROM sim_ligne")
            self.cx.execute("DELETE FROM sim_poste")
            self.cx.executemany(
                "INSERT INTO sim_groupe(ordre, id, donnees_json) VALUES (?, ?, ?)",
                [(i, g["id"], json.dumps(g, ensure_ascii=False)) for i, g in enumerate(groupes)])
            self.cx.executemany(
                "INSERT INTO sim_poste(ordre, id, nom, lon, lat, is_source) VALUES (?, ?, ?, ?, ?, ?)",
                [(i, p["id"], p["name"], p["lon"], p["lat"], int(p["is_source"])) for i, p in enumerate(postes)])
            self.cx.executemany(
                "INSERT INTO sim_ligne(ordre, id, poste_a, poste_b, hors_service, origine_json) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                [(i, lg["id"], lg["poste_a"], lg["poste_b"],
                  None if lg["hors_service"] is None else int(lg["hors_service"]),
                  None if lg["origine"] is None else json.dumps(lg["origine"], ensure_ascii=False))
                 for i, lg in enumerate(lignes)])
            self.cx.execute("INSERT INTO sim_reseau_maj(id, enregistre_le) VALUES (1, ?) "
                            "ON CONFLICT(id) DO UPDATE SET enregistre_le = excluded.enregistre_le", (quand,))
        return quand

    def effacer_reseau(self) -> None:
        with self._verrou, self.cx:
            self.cx.execute("DELETE FROM sim_groupe")
            self.cx.execute("DELETE FROM sim_ligne")
            self.cx.execute("DELETE FROM sim_poste")
            self.cx.execute("DELETE FROM sim_reseau_maj")

    # --- Consignations saisies dans l'interface ---------------------------------------------
    def lister_consignations(self) -> list[dict[str, Any]]:
        return self._lignes("SELECT id, ligne_id, debut, fin, motif, cree_le FROM consignation_saisie "
                            "ORDER BY debut, id")

    def ajouter_consignation(self, ligne_id: str, debut: str, fin: str, motif: str) -> dict[str, Any]:
        with self._verrou, self.cx:
            cur = self.cx.execute("INSERT INTO consignation_saisie(ligne_id, debut, fin, motif) VALUES (?, ?, ?, ?)",
                                  (ligne_id, debut, fin, motif))
        return self._lignes("SELECT id, ligne_id, debut, fin, motif, cree_le FROM consignation_saisie WHERE id = ?",
                            (cur.lastrowid,))[0]

    def supprimer_consignation(self, ident: int) -> bool:
        with self._verrou, self.cx:
            return self.cx.execute("DELETE FROM consignation_saisie WHERE id = ?", (ident,)).rowcount > 0

    def consignations_a(self, t: str) -> list[str]:
        """Lignes consignées à l'instant ``t`` (ISO, bornes incluses)."""
        return [r["ligne_id"] for r in self._lignes(
            "SELECT ligne_id FROM consignation_saisie WHERE debut <= ? AND ? <= fin", (t, t))]

    def periodes_consignations(self) -> list[tuple[str, str]]:
        return [(r["debut"], r["fin"]) for r in self._lignes("SELECT debut, fin FROM consignation_saisie")]

    # --- Instantanés (snapshots) ---------------------------------------------------------
    def enregistrer_instantane(self, date_heure: str, consignations_json: str, etat_json: str,
                               label: str = "", auteur: str = "") -> int:
        with self._verrou, self.cx:
            cur = self.cx.execute(
                "INSERT INTO instantane(label, date_heure, consignations_json, etat_json, auteur) "
                "VALUES (?, ?, ?, ?, ?)", (label, date_heure, consignations_json, etat_json, auteur))
            return cur.lastrowid  # type: ignore[return-value]

    def lister_instantanes(self, limite: int = 100) -> list[dict[str, Any]]:
        return self._lignes(
            "SELECT id, label, date_heure, auteur, cree_le FROM instantane ORDER BY id DESC LIMIT ?", (limite,))

    def lire_instantane(self, iid: int) -> dict[str, Any] | None:
        lignes = self._lignes("SELECT * FROM instantane WHERE id = ?", (iid,))
        if not lignes:
            return None
        row = lignes[0]
        return {
            "id": row["id"], "label": row["label"], "date_heure": row["date_heure"], "auteur": row["auteur"],
            "cree_le": row["cree_le"],
            "consignations": json.loads(row["consignations_json"]),
            "etat": json.loads(row["etat_json"]),
        }

    def supprimer_instantane(self, iid: int) -> bool:
        with self._verrou, self.cx:
            return self.cx.execute("DELETE FROM instantane WHERE id = ?", (iid,)).rowcount > 0

