"""Charge des lignes (flux DC) et déclenchements en cascade : calcul pur, puis route de l'API."""

import sqlite3
from pathlib import Path

import pytest

from backend.config import charger_config
from backend.core.cascade import cascade_surcharges
from backend.core.flux_dc import LigneElectrique
from backend.data.importer import charger_base

from .conftest import donnees_jouet


def triangle(cap_sa: float, cap_sb: float, cap_ab: float = 100.0) -> list[LigneElectrique]:
    return [LigneElectrique("S-A", "S", "A", 1.0, cap_sa), LigneElectrique("S-B", "S", "B", 1.0, cap_sb),
            LigneElectrique("A-B", "A", "B", 1.0, cap_ab)]


POSTES = ["S", "A", "B"]
SOURCES = {"S": 1.0}


def test_charges_sans_declenchement():
    res = cascade_surcharges(POSTES, triangle(100, 100), ["S-A", "S-B", "A-B"], {"A": 60, "B": 60}, SOURCES)
    assert res.declenchements == () and res.postes_coupes == ()
    assert res.lignes["S-A"].taux == pytest.approx(0.6) and res.lignes["A-B"].taux == pytest.approx(0.0)


def test_ligne_critique_declenchee_puis_cascade():
    # S→A 30, S→B 50 (100 % de 50 MW) : S-B déclenche ; S-A porte alors 80 MW > 75 : déclenche aussi.
    res = cascade_surcharges(POSTES, triangle(75, 50), ["S-A", "S-B", "A-B"], {"A": 10, "B": 70}, SOURCES)
    assert res.declenchements == ("S-B", "S-A")
    assert res.lignes["S-B"].declenchee and res.lignes["S-B"].taux == pytest.approx(1.0)
    assert res.lignes["S-A"].taux == pytest.approx(80 / 75) and res.lignes["S-A"].transit_mw == 0
    assert set(res.postes_coupes) == {"A", "B"}


def test_perte_d_une_ligne_reporte_la_charge():
    res = cascade_surcharges(POSTES, triangle(100, 100), ["S-A", "A-B"], {"A": 60, "B": 60}, SOURCES)
    # S-B absente : S-A porte 120 MW (critique) et déclenche ; A et B ne sont plus alimentés.
    assert res.declenchements == ("S-A",) and set(res.postes_coupes) == {"A", "B"}
    assert "S-B" not in res.lignes                       # absente au départ : pas de charge


PARAMS = """ligne_id,reactance_pu,capacite_mw
S-A_A,1,20
S-A_B,1,20
A-B,1,30
S-C,1,30
C-B,1,30
B-D,1,30
"""


@pytest.fixture
def client_charges(tmp_path: Path):
    from fastapi.testclient import TestClient

    from backend.app.main import creer_app

    base = tmp_path / "jouet.db"
    with sqlite3.connect(base) as cx:
        charger_base(cx, donnees_jouet())
    (tmp_path / "params.csv").write_text(PARAMS)
    cfg = charger_config()
    cfg["paths"] = {**cfg["paths"], "database": str(base), "reports_dir": str(tmp_path / "rapports"),
                    "database_historique": str(tmp_path / "historique.db"),
                    "database_simulation": str(tmp_path / "simulation.db"),
                    "database_meteo": str(tmp_path / "meteo.db"), "line_params": str(tmp_path / "params.csv")}
    cfg["network"] = {**cfg["network"], "source_stations": ["S"]}
    cfg["flux"] = {"hourly_profile": [1.0] * 24}
    cfg["api"] = {**cfg["api"], "api_key": ""}
    return TestClient(creer_app(cfg))


def charges(rep) -> dict[str, dict]:
    return {lg["id"]: lg for lg in rep.json()["lignes"]}


def test_api_reseau_reel(client_charges):
    # D (20 MW) et B (5 MW) alimentés par S-A (2 circuits) puis A-B, et par S-C puis C-B.
    rep = client_charges.post("/network/charges", json={"datetime": "2027-01-02T10:00:00"})
    assert rep.status_code == 200
    corps = rep.json()
    assert corps["seuils"] == {"degrade_debut": 0.5, "critique": 1.0}
    lignes = charges(rep)
    assert lignes["B-D"]["taux"] == pytest.approx(20 / 30, abs=1e-3)
    assert corps["declenchements"] == [] and not any(lg["declenchee"] for lg in lignes.values())
    # Chantier sur S-C (05/01 8 h – 07/01 17 h) : tout passe par S-A et A-B, plus chargées.
    pendant = charges(client_charges.post("/network/charges", json={"datetime": "2027-01-05T10:00:00"}))
    assert "S-C" not in pendant
    assert pendant["A-B"]["taux"] == pytest.approx(25 / 30, abs=1e-3)
    assert pendant["A-B"]["taux"] > lignes["A-B"]["taux"]


def test_api_reseau_simule_declenchement(client_charges):
    postes = [{"id": p, "is_source": p == "S"} for p in "SABCD"]
    lignes = [{"id": n, "poste_a": n[0], "poste_b": n[2], "hors_service": None}
              for n in ["S-A_A", "S-A_B", "A-B", "S-C", "C-B", "B-D"]]
    # S-A_B et S-C coupées en simulation : S-A_A porte 25 MW pour 20 → déclenchée, B et D coupés.
    forcees = [{**lg, "hors_service": True} if lg["id"] in ("S-A_B", "S-C") else lg for lg in lignes]
    rep = client_charges.post("/network/charges", json={"datetime": "2027-01-02T10:00:00",
                                                         "reseau": {"postes": postes, "lignes": forcees}})
    corps = rep.json()
    assert corps["declenchements"] == ["S-A_A"]
    assert charges(rep)["S-A_A"]["declenchee"] and charges(rep)["S-A_A"]["taux"] == pytest.approx(1.25)
    assert set(corps["postes_coupes"]) >= {"B", "D"}
    # Ligne ajoutée (sans paramètres) : réactance et capacité médianes ; non forcée, en service.
    ajout = [*lignes, {"id": "S-D", "poste_a": "S", "poste_b": "D", "hors_service": None}]
    rep = client_charges.post("/network/charges", json={"datetime": "2027-01-02T10:00:00",
                                                         "reseau": {"postes": postes, "lignes": ajout}})
    assert charges(rep)["S-D"]["capacite_mw"] == 30 and charges(rep)["B-D"]["taux"] < 20 / 30


def test_api_date_hors_series(client_charges):
    assert client_charges.post("/network/charges", json={"datetime": "2024-06-01T00:00:00"}).status_code == 422
