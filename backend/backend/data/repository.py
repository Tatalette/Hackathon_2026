"""Requêtes sur la base SQLite. Toutes paramétrées (pas d'injection SQL)."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from datetime import datetime
from functools import cached_property, lru_cache
from typing import Any

import pandas as pd

from ..core.models import Element, Ligne, Poste, TypeElement
from ..core.secours import DonneesSecours
from ..core.topology import Reseau
from .db import preparer_vues_lecture
from .importer import FMT


class Repository:
    """``connexion`` est une connexion ou une fonction qui l'ouvre au premier besoin (démarrage
    de l'API possible avant la création de la base)."""

    def __init__(self, connexion: sqlite3.Connection | Callable[[], sqlite3.Connection]):
        self._connexion = connexion
        # Consignations saisies dans l'interface (base de simulation, seule base écrite par l'API).
        self.saisies: Any = None

    def brancher_saisies(self, depot: Any) -> None:
        """``depot`` fournit ``consignations_a(t)`` et ``periodes_consignations()``."""
        self.saisies = depot

    @cached_property
    def cx(self) -> sqlite3.Connection:
        if isinstance(self._connexion, sqlite3.Connection):  # une connexion est elle-même « callable »
            cx = self._connexion
        else:
            cx = self._connexion()
        preparer_vues_lecture(cx)  # dispo_toutes / transit_tous (avec ou sans base historique)
        return cx

    def _lignes(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        return [dict(r) for r in self.cx.execute(sql, params)]

    # --- Référentiel ---------------------------------------------------------
    @cached_property
    def reseau(self) -> Reseau:
        postes = {r["id"]: Poste(r["id"], r["lat"], r["lon"], bool(r["coord_approx"]), bool(r["is_source"]))
                  for r in self._lignes("SELECT * FROM poste ORDER BY id")}
        lignes = {r["id"]: Ligne(r["id"], r["poste_a"], r["poste_b"], r["circuit"], r["liaison"], r["tension_kv"])
                  for r in self._lignes("SELECT * FROM ligne ORDER BY id")}
        return Reseau(postes, lignes)

    def donnees_secours(self, saisons: dict[str, list[list[int]]]) -> DonneesSecours:
        conso = {(r["poste_id"], r["semaine"]): r["mw"] for r in self._lignes("SELECT * FROM conso_semaine")}
        reprise = {(r["poste_id"], r["saison"]): r["mw"] for r in self._lignes("SELECT * FROM limite_reprise")}
        return DonneesSecours(conso, reprise, saisons)

    def postes_avec_conso(self) -> set[str]:
        return {r["poste_id"] for r in self._lignes("SELECT DISTINCT poste_id FROM conso_semaine")}

    # --- Séries temporelles --------------------------------------------------
    def plages(self) -> dict[str, dict[str, str]]:
        return {r["source"]: {"debut": r["debut"], "fin": r["fin"], "pas": "PT1H"}
                for r in self._lignes("SELECT source, MIN(ts) AS debut, MAX(ts) AS fin "
                                      "FROM dispo_toutes GROUP BY source")}

    def dispo_a(self, source: str, date: datetime) -> dict[str, int]:
        rows = self._lignes("SELECT ligne_id, valeur FROM dispo_toutes WHERE source = ? AND ts = ?",
                            (source, date.strftime(FMT)))
        return {r["ligne_id"]: r["valeur"] for r in rows}

    def lignes_en_evenement(self, date: datetime) -> set[str]:
        t = date.strftime(FMT)  # bornes incluses (H5)
        return {r["ligne_id"] for r in self._lignes(
            "SELECT ligne_id FROM evenement WHERE debut <= ? AND ? <= fin", (t, t))}

    def consignations_manuelles_a(self, date: datetime) -> list[Element]:
        """Consignations saisies à la main actives à cette date (bornes incluses)."""
        t = date.strftime(FMT)
        try:
            rows = self._lignes("SELECT element_type, element_id FROM consignation_manuelle "
                                "WHERE debut <= ? AND ? <= fin", (t, t))
        except sqlite3.OperationalError:  # base créée avant la migration 002
            rows = []
        saisies = self.saisies.consignations_a(t) if self.saisies else []
        return [*(Element(TypeElement(r["element_type"]), r["element_id"]) for r in rows),
                *(Element.ligne(lg) for lg in saisies)]

    def periodes_consignations_manuelles(self) -> list[tuple[str, str]]:
        """(début, fin) de toutes les consignations saisies à la main."""
        try:
            rows = self._lignes("SELECT debut, fin FROM consignation_manuelle")
        except sqlite3.OperationalError:  # base créée avant la migration 002
            rows = []
        saisies = self.saisies.periodes_consignations() if self.saisies else []
        return [*((r["debut"], r["fin"]) for r in rows), *saisies]

    def transits_a(self, date: datetime) -> dict[str, float]:
        rows = self._lignes("SELECT ligne_id, mw FROM transit_tous WHERE ts = ?", (date.strftime(FMT),))
        return {r["ligne_id"]: r["mw"] for r in rows}

    def contraintes(self, lignes: list[str]) -> list[dict[str, Any]]:
        if not lignes:
            return []
        marqueurs = ",".join("?" * len(lignes))
        return self._lignes(
            f"SELECT ligne_id, numero, texte FROM contrainte WHERE ligne_id IN ({marqueurs}) "  # noqa: S608
            "ORDER BY ligne_id, numero", tuple(lignes))

    def evenements(self, debut: datetime | None = None, fin: datetime | None = None) -> list[dict[str, Any]]:
        d = debut.strftime(FMT) if debut else "0000"
        f = fin.strftime(FMT) if fin else "9999"
        return self._lignes("SELECT * FROM evenement WHERE fin >= ? AND debut <= ? ORDER BY debut, ligne_id", (d, f))

    def serie_indisponibilites(self, source: str) -> pd.DataFrame:
        """Table (ts x ligne) des valeurs de disponibilité d'une source, mise en cache."""
        return _serie(self.cx, source)


@lru_cache(maxsize=4)
def _serie(cx: sqlite3.Connection, source: str) -> pd.DataFrame:
    df = pd.read_sql_query("SELECT ts, ligne_id, valeur FROM dispo_toutes WHERE source = ?", cx, params=(source,))
    return df.pivot(index="ts", columns="ligne_id", values="valeur").sort_index()
