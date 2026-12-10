"""Réseau jouet à résultat connu, base SQLite temporaire et client de l'API.

        S ==== A ---- B          S : source       S-A : double circuit (_A/_B)
        |             |          D : poste en antenne sur B
        +---- C ------+
                      |
                      D
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pandas as pd
import pytest

from backend.config import charger_config
from backend.core.models import Ligne, Poste
from backend.core.secours import DonneesSecours
from backend.core.topology import Reseau, parser_ligne
from backend.data.importer import DonneesNormalisees, charger_base

NOMS_LIGNES = ["S-A_A", "S-A_B", "A-B", "S-C", "C-B", "B-D"]
COORDS = {"S": (42.0, 9.0), "A": (42.1, 9.1), "B": (42.0, 9.2), "C": (41.9, 9.1), "D": (41.9, 9.3)}
SAISONS = {"hiver": [[1, 13], [44, 53]], "ete": [[14, 43]]}


@pytest.fixture
def reseau() -> Reseau:
    lignes: dict[str, Ligne] = {n: parser_ligne(n) for n in NOMS_LIGNES}
    postes = {p: Poste(p, lat, lon, is_source=(p == "S")) for p, (lat, lon) in COORDS.items()}
    return Reseau(postes, lignes)


@pytest.fixture
def secours() -> DonneesSecours:
    semaines = range(1, 53)
    return DonneesSecours(
        conso={("D", s): 20.0 for s in semaines} | {("B", s): 5.0 for s in semaines},
        reprise={("D", "hiver"): 15.0, ("D", "ete"): 25.0, ("B", "hiver"): 0.0, ("B", "ete"): 0.0},
        saisons=SAISONS,
    )


def donnees_jouet() -> DonneesNormalisees:
    heures = pd.date_range("2027-01-01", periods=24 * 14, freq="h").strftime("%Y-%m-%dT%H:%M:%S")
    dispo = []
    for ts in heures:
        for ligne in NOMS_LIGNES:
            hors_service = ligne == "S-C" and "2027-01-05T08:00:00" <= ts <= "2027-01-07T17:00:00"  # chantier sur S-C
            dispo.append((ts, ligne, "prev", 0 if hors_service else 1))
    lignes = pd.DataFrame([vars(parser_ligne(n)) for n in NOMS_LIGNES])
    return DonneesNormalisees(
        postes=pd.DataFrame([{"id": p, "lat": la, "lon": lo, "coord_approx": 0, "is_source": int(p == "S")}
                             for p, (la, lo) in COORDS.items()]),
        lignes=lignes,
        dispo=pd.DataFrame(dispo, columns=["ts", "ligne_id", "source", "valeur"]),
        transits=pd.DataFrame([(heures[0], n, 10.0) for n in NOMS_LIGNES], columns=["ts", "ligne_id", "mw"]),
        evenements=pd.DataFrame([{"ligne_id": "S-C", "debut": "2027-01-05T08:00:00", "fin": "2027-01-07T17:00:00",
                                  "duree_h": 58, "coherent": 1}]),
        contraintes=pd.DataFrame([{"ligne_id": "S-C", "numero": 1, "texte": "Contrainte fictive de test"}]),
        conso=pd.DataFrame([{"poste_id": p, "semaine": s, "mw": mw} for s in range(1, 53)
                            for p, mw in (("D", 20.0), ("B", 5.0))]),
        reprise=pd.DataFrame([{"poste_id": "D", "saison": "hiver", "mw": 15.0},
                              {"poste_id": "D", "saison": "ete", "mw": 25.0},
                              {"poste_id": "B", "saison": "hiver", "mw": 0.0},
                              {"poste_id": "B", "saison": "ete", "mw": 0.0}]),
    )


@pytest.fixture
def client(tmp_path: Path):
    """Client de l'API branché sur une base jouet (aucun fichier Excel nécessaire)."""
    from fastapi.testclient import TestClient

    from backend.app.main import creer_app

    base = tmp_path / "jouet.db"
    with sqlite3.connect(base) as cx:
        charger_base(cx, donnees_jouet())
    cfg = charger_config()
    cfg["paths"] = {**cfg["paths"], "database": str(base), "reports_dir": str(tmp_path / "rapports"),
                    "database_historique": str(tmp_path / "historique.db"),
                    "database_simulation": str(tmp_path / "simulation.db"),
                    "database_meteo": str(tmp_path / "meteo.db")}
    cfg["network"] = {**cfg["network"], "source_stations": ["S"]}
    cfg["api"] = {**cfg["api"], "api_key": ""}
    return TestClient(creer_app(cfg))
