"""Communes de Corse : téléchargement (geo.api.gouv.fr), stockage dans la base principale, requêtes.

Source : API Découpage administratif d'Etalab (https://geo.api.gouv.fr), données ouvertes sous
Licence Ouverte 2.0, sans clé. Seuls les codes de département (2A, 2B) sont envoyés au service.

Chaque commune a deux points : la mairie, utilisée pour l'affichage (c'est là qu'est le village),
et le centre géométrique du territoire, conservé à titre indicatif.
"""

from __future__ import annotations

import json
import sqlite3
import unicodedata
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

CHAMPS_API = "nom,code,codesPostaux,centre,mairie,population,surface,codeDepartement"
SOURCE = "geo.api.gouv.fr (Etalab, Licence Ouverte 2.0)"


class CommunesIndisponibles(RuntimeError):
    """Table vide ou absente : l'import n'a pas encore été lancé."""


@dataclass(frozen=True)
class Commune:
    code_insee: str
    nom: str
    departement: str
    codes_postaux: tuple[str, ...]
    population: int | None
    surface_ha: float | None
    lat: float
    lon: float
    centre_lat: float | None
    centre_lon: float | None

    def en_dict(self) -> dict[str, Any]:
        return {"code_insee": self.code_insee, "nom": self.nom, "departement": self.departement,
                "codes_postaux": list(self.codes_postaux), "population": self.population,
                "surface_ha": self.surface_ha, "lat": self.lat, "lon": self.lon}


def normaliser(texte: str) -> str:
    """« Évisa-Ota » → « evisa ota » : minuscules, sans accents, tirets et apostrophes en espaces."""
    for sep in "-'’":
        texte = texte.replace(sep, " ")
    sans_accents = unicodedata.normalize("NFKD", texte).encode("ascii", "ignore").decode()
    return " ".join(sans_accents.lower().split())


def _point(geo: dict[str, Any] | None) -> tuple[float, float] | None:
    if not geo or geo.get("type") != "Point":
        return None
    lon, lat = geo["coordinates"][:2]
    return float(lat), float(lon)


def depuis_api(enregistrement: dict[str, Any]) -> Commune | None:
    """Convertit un élément de la réponse ; ``None`` s'il n'a aucune position exploitable."""
    mairie, centre = _point(enregistrement.get("mairie")), _point(enregistrement.get("centre"))
    position = mairie or centre
    if position is None:
        return None
    surface = enregistrement.get("surface")
    return Commune(
        code_insee=str(enregistrement["code"]),
        nom=str(enregistrement["nom"]),
        departement=str(enregistrement.get("codeDepartement") or str(enregistrement["code"])[:2]),
        codes_postaux=tuple(enregistrement.get("codesPostaux") or ()),
        population=enregistrement.get("population"),
        surface_ha=float(surface) if surface is not None else None,
        lat=position[0], lon=position[1],
        centre_lat=centre[0] if centre else None, centre_lon=centre[1] if centre else None,
    )


class ClientGeoApi:
    """Client minimal de l'API Découpage administratif."""

    def __init__(self, cfg_communes: dict[str, Any], http: httpx.Client | None = None):
        self.cfg = cfg_communes
        self.http = http or httpx.Client(timeout=float(cfg_communes.get("timeout_s", 20)))

    def brut(self) -> list[dict[str, Any]]:
        """Réponse brute, tous départements configurés confondus (pour un import hors ligne ultérieur)."""
        base = self.cfg["api_url"].rstrip("/")
        resultats: list[dict[str, Any]] = []
        for dep in self.cfg["departements"]:
            rep = self.http.get(f"{base}/departements/{dep}/communes", params={"fields": CHAMPS_API, "format": "json"})
            rep.raise_for_status()
            resultats.extend(rep.json())
        return resultats


def convertir(brut: Iterable[dict[str, Any]]) -> tuple[list[Commune], int]:
    """Communes exploitables et nombre d'éléments ignorés (sans position)."""
    communes, ignorees = [], 0
    for e in brut:
        c = depuis_api(e)
        if c is None:
            ignorees += 1
        else:
            communes.append(c)
    return communes, ignorees


def lire_fichier(fichier: Path) -> list[dict[str, Any]]:
    return json.loads(fichier.read_text(encoding="utf-8"))


def enregistrer(cx: sqlite3.Connection, communes: list[Commune], source: str = SOURCE) -> int:
    """Remplace le contenu de la table ``commune`` (transaction unique)."""
    maintenant = datetime.now().isoformat(timespec="seconds")
    with cx:
        cx.execute("DELETE FROM commune")
        cx.executemany(
            "INSERT INTO commune (code_insee, nom, nom_recherche, departement, codes_postaux, population, "
            "surface_ha, lat, lon, centre_lat, centre_lon, source, importe_le) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [(c.code_insee, c.nom, normaliser(c.nom), c.departement, ",".join(c.codes_postaux), c.population,
              c.surface_ha, c.lat, c.lon, c.centre_lat, c.centre_lon, source, maintenant) for c in communes],
        )
    return len(communes)


def _commune(r: sqlite3.Row) -> Commune:
    return Commune(r["code_insee"], r["nom"], r["departement"],
                   tuple(cp for cp in r["codes_postaux"].split(",") if cp), r["population"], r["surface_ha"],
                   r["lat"], r["lon"], r["centre_lat"], r["centre_lon"])


class CommunesRepository:
    """Lecture des communes (connexion en lecture seule fournie par une fabrique)."""

    def __init__(self, fabrique: Callable[[], sqlite3.Connection]):
        self._fabrique = fabrique

    def _lire(self, sql: str, params: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        try:
            cx = self._fabrique()
        except FileNotFoundError as e:  # base pas encore créée
            raise CommunesIndisponibles(str(e)) from e
        try:
            return cx.execute(sql, params).fetchall()
        except sqlite3.OperationalError as e:  # table absente : migrations non appliquées
            raise CommunesIndisponibles(str(e)) from e
        finally:
            cx.close()

    def lister(self, population_min: int = 0, departement: str | None = None) -> list[Commune]:
        sql = "SELECT * FROM commune WHERE COALESCE(population, 0) >= ?"
        params: tuple[Any, ...] = (population_min,)
        if departement:
            sql += " AND departement = ?"
            params += (departement.upper(),)
        lignes = self._lire(sql + " ORDER BY population DESC, nom", params)
        if not lignes and not self._lire("SELECT 1 FROM commune LIMIT 1"):
            raise CommunesIndisponibles("table commune vide")
        return [_commune(r) for r in lignes]

    def par_code(self, code_insee: str) -> Commune | None:
        lignes = self._lire("SELECT * FROM commune WHERE code_insee = ?", (code_insee.upper(),))
        return _commune(lignes[0]) if lignes else None

    def rechercher(self, texte: str, limite: int = 10) -> list[Commune]:
        """Nom exact, puis début de nom, puis nom contenant le texte ; à égalité, la plus peuplée."""
        q = normaliser(texte)
        if not q:
            return []
        motif = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        debut = motif[1:]
        lignes = self._lire(
            "SELECT *, CASE WHEN nom_recherche = ? THEN 0 WHEN nom_recherche LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END "
            "AS rang FROM commune WHERE nom_recherche LIKE ? ESCAPE '\\' OR codes_postaux LIKE ? ESCAPE '\\' "
            "ORDER BY rang, population DESC, nom LIMIT ?",
            (q, debut, motif, motif, limite),
        )
        return [_commune(r) for r in lignes]
