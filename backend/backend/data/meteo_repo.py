"""Base météo (``data/meteo.db``, non versionnée) : heures Open-Meteo de m-3 à j+5 sur la grille.

Les écritures sont sérialisées par un verrou (SQLite n'accepte qu'un écrivain à la fois). Seuls
les nœuds de la grille régulière y figurent, jamais les positions des postes.
"""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Callable
from datetime import date, datetime
from typing import Any

import numpy as np

from ..core.meteo import VARIABLES, GrilleMeteo
from .db import appliquer_migrations

FMT = "%Y-%m-%dT%H:%M:%S"


def _cle(x: float) -> float:
    return round(float(x), 4)


class MeteoRepository:
    def __init__(self, connexion: Callable[[], sqlite3.Connection]):
        self._connexion = connexion
        self._cx: sqlite3.Connection | None = None
        self._verrou = threading.RLock()  # aussi pour les lectures : connexion partagée entre threads

    @property
    def cx(self) -> sqlite3.Connection:
        with self._verrou:  # ouverture unique, même si deux threads arrivent ensemble
            if self._cx is None:
                self._cx = self._connexion()
                appliquer_migrations(self._cx, "meteo")
            return self._cx

    # --- Écriture --------------------------------------------------------------------------
    def ecrire(self, g: GrilleMeteo) -> int:
        """Ajoute ou remplace les heures de la grille ``g`` ; renvoie le nombre de lignes écrites."""
        colonnes = ", ".join(VARIABLES)
        sql = (f"INSERT OR REPLACE INTO meteo_horaire (ts, lat, lon, {colonnes}) "  # noqa: S608 - noms fixes
               f"VALUES (?, ?, ?, {', '.join('?' * len(VARIABLES))})")
        lignes = []
        for k, t in enumerate(g.instants):
            ts = t.strftime(FMT)
            for i, la in enumerate(g.lats):
                for j, lo in enumerate(g.lons):
                    valeurs = [g.champs[v][k, i, j] for v in VARIABLES]
                    lignes.append((ts, _cle(la), _cle(lo),
                                   *(None if np.isnan(x) else float(x) for x in valeurs)))
        with self._verrou, self.cx:
            self.cx.executemany(sql, lignes)
        return len(lignes)

    def journaliser(self, debut: date, fin: date, nature: str, points: int, lignes: int, modele: str,
                    statut: str, message: str, quand: datetime) -> None:
        with self._verrou, self.cx:
            self.cx.execute(
                "INSERT INTO meteo_maj (run_at, debut, fin, nature, points, lignes, modele, statut, message) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (quand.isoformat(timespec="seconds"), debut.isoformat(), fin.isoformat(), nature,
                 points, lignes, modele, statut, message[:500]))

    def purger(self, avant: datetime) -> int:
        """Supprime les heures antérieures à ``avant`` (au-delà de la profondeur conservée)."""
        with self._verrou, self.cx:
            return self.cx.execute("DELETE FROM meteo_horaire WHERE ts < ?", (avant.strftime(FMT),)).rowcount

    # --- Lecture ---------------------------------------------------------------------------
    def plage(self) -> tuple[datetime, datetime] | None:
        with self._verrou:
            debut, fin = self.cx.execute("SELECT MIN(ts), MAX(ts) FROM meteo_horaire").fetchone()
        return None if debut is None else (datetime.fromisoformat(debut), datetime.fromisoformat(fin))

    def derniere_maj(self, nature: str = "recent") -> dict[str, Any] | None:
        with self._verrou:
            r = self.cx.execute("SELECT run_at, modele FROM meteo_maj WHERE nature = ? AND statut = 'ok' "
                                "ORDER BY id DESC LIMIT 1", (nature,)).fetchone()
        return None if r is None else {"run_at": datetime.fromisoformat(r[0]), "modele": r[1]}

    def heures_par_jour(self, debut: date, fin: date) -> dict[date, int]:
        """Nombre de lignes (heures × nœuds) enregistrées pour chaque jour de ``debut`` à ``fin`` inclus."""
        with self._verrou:
            rows = self.cx.execute(
                "SELECT substr(ts, 1, 10), COUNT(*) FROM meteo_horaire WHERE ts >= ? AND ts < ? GROUP BY 1",
                (f"{debut.isoformat()}T00:00:00", f"{date.fromordinal(fin.toordinal() + 1).isoformat()}T00:00:00"),
            ).fetchall()
        return {date.fromisoformat(j): n for j, n in rows}

    def lire(self, debut: datetime, fin: datetime, lats: np.ndarray, lons: np.ndarray,
             modele: str) -> GrilleMeteo | None:
        """Heures enregistrées entre ``debut`` et ``fin`` (incluses) sur la grille ``lats`` × ``lons``.

        Seules les heures présentes sont renvoyées ; un nœud absent vaut NaN. ``None`` si aucune heure.
        """
        with self._verrou:
            rows = self.cx.execute(
                f"SELECT ts, lat, lon, {', '.join(VARIABLES)} FROM meteo_horaire "  # noqa: S608 - noms fixes
                "WHERE ts >= ? AND ts <= ? ORDER BY ts", (debut.strftime(FMT), fin.strftime(FMT))).fetchall()
        if not rows:
            return None
        instants = sorted({r[0] for r in rows})
        ik = {t: k for k, t in enumerate(instants)}
        il = {_cle(x): i for i, x in enumerate(lats)}
        jl = {_cle(x): j for j, x in enumerate(lons)}
        champs = {v: np.full((len(instants), len(lats), len(lons)), np.nan) for v in VARIABLES}
        for r in rows:
            i, j = il.get(r[1]), jl.get(r[2])
            if i is None or j is None:
                continue
            for n, v in enumerate(VARIABLES):
                x = r[3 + n]
                if x is not None:
                    champs[v][ik[r[0]], i, j] = x
        return GrilleMeteo(tuple(datetime.fromisoformat(t) for t in instants), lats, lons, champs, "prevision", modele)
