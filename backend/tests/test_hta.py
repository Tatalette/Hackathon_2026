"""Réseau HTA : répartition de charge, perte d'un tronçon et reprise par bouclage, générateur, API.

Réseau jouet (20 kV, consigne 1,00 p.u.) :

    S ── A1 ── A2 ── A3          départ A
    │                 ┆          bouclage BCL (normalement ouvert) entre A3 et B2
    └─── B1 ── B2 ┄┄┄┘          départ B
"""

from __future__ import annotations

import math
import sqlite3
from datetime import datetime

import pytest

from backend.core.hta import (
    Branche,
    LimitesHTA,
    ReseauHTA,
    Source,
    analyser_perte,
    caracteristiques,
    etat_reseau,
    repartition,
)
from backend.data.generate_bt import CommuneHTA, PosteHTB, hors_service_a, peupler_base


def _troncon(id_: str, a: str, b: str, km: float, section: float = 148.0) -> Branche:
    r, x, i_max = caracteristiques(section, "aluminium", True, km)
    return Branche(id_, a, b, r, x, i_max, km)


def jouet(charge_kw: float = 1000.0, bouclage_km: float = 2.0) -> ReseauHTA:
    troncons = [_troncon("A1", "S", "a1", 3), _troncon("A2", "a1", "a2", 3), _troncon("A3", "a2", "a3", 3),
                _troncon("B1", "S", "b1", 2), _troncon("B2", "b1", "b2", 2)]
    bouclage = _troncon("BCL", "a3", "b2", bouclage_km)
    return ReseauHTA(
        sources={"S": Source("S", 20.0, 1.0)},
        troncons={t.id: t for t in troncons}, bouclages={"BCL": bouclage},
        charges_pointe_kw={n: charge_kw for n in ("a1", "a2", "a3", "b1", "b2")},
        clients={n: 100 for n in ("a1", "a2", "a3", "b1", "b2")},
    )


def test_chute_de_tension_conforme_a_la_formule_approchee() -> None:
    r, x, i_max = caracteristiques(148, "aluminium", True, 10)
    reseau = ReseauHTA({"S": Source("S", 20, 1.0)}, {"L": Branche("L", "S", "n", r, x, i_max, 10)}, {}, {"n": 3000})
    etat = repartition(reseau, reseau.charges_pointe_kw, reseau.troncons.values())
    q = 3000 * math.tan(math.acos(0.93))
    approchee = (r * 3000 + x * q) / 20**2 / 1000
    assert 1 - etat.tension_pu["n"] == pytest.approx(approchee, rel=0.06)
    pertes = etat.transit_kw["L"] - 3000
    assert pertes == pytest.approx(3 * etat.intensite_a["L"] ** 2 * r / 1000, rel=1e-6)


def test_tension_decroissante_le_long_du_depart() -> None:
    reseau = jouet()
    etat = etat_reseau(reseau, reseau.charges_pointe_kw)
    u = etat.tension_pu
    assert u["S"] == pytest.approx(1.0)
    assert u["S"] > u["a1"] > u["a2"] > u["a3"]
    assert etat.intensite_a["A1"] > etat.intensite_a["A2"] > etat.intensite_a["A3"]
    assert not etat.noeuds_coupes and not etat.bouclages_fermes


def test_bouclage_ferme_sans_coupure_refuse() -> None:
    reseau = jouet()
    with pytest.raises(ValueError, match="non radial"):
        repartition(reseau, reseau.charges_pointe_kw, [*reseau.troncons.values(), reseau.bouclages["BCL"]])


def test_perte_en_tete_reprise_totale_par_bouclage() -> None:
    reseau = jouet()
    a = analyser_perte(reseau, reseau.charges_pointe_kw, "A1")
    assert a.noeuds_coupes_sans_reprise == {"a1", "a2", "a3"}
    assert a.noeuds_realimentes == {"a1", "a2", "a3"} and not a.noeuds_coupes
    assert a.apres.bouclages_fermes == ["BCL"]
    # Le départ B porte maintenant tout : sa tension baisse, et a1 est désormais le point le plus éloigné.
    assert a.apres.tension_pu["b2"] < a.avant.tension_pu["b2"]
    assert a.apres.tension_pu["a1"] < a.apres.tension_pu["a3"]
    assert a.clients(reseau, a.noeuds_coupes_sans_reprise) == 300


def test_reprise_partielle_si_la_tension_serait_trop_basse() -> None:
    reseau = jouet(charge_kw=2500.0, bouclage_km=15.0)  # bouclage long et charges fortes
    a = analyser_perte(reseau, reseau.charges_pointe_kw, "A1")
    assert a.noeuds_realimentes and a.noeuds_coupes          # une partie seulement
    assert "a3" in a.noeuds_realimentes                       # les plus proches du bouclage d'abord
    assert "a1" in a.noeuds_coupes
    assert min(a.apres.tension_pu.values()) >= LimitesHTA().u_min_secours_pu
    assert a.statut(LimitesHTA()) == "coupe"


def test_sans_bouclage_l_aval_reste_coupe() -> None:
    reseau = jouet()
    sans = ReseauHTA(reseau.sources, reseau.troncons, {}, reseau.charges_pointe_kw, reseau.clients)
    a = analyser_perte(sans, sans.charges_pointe_kw, "A2")
    assert a.noeuds_coupes == {"a2", "a3"} and not a.noeuds_realimentes


def test_troncon_inconnu() -> None:
    reseau = jouet()
    with pytest.raises(KeyError):
        etat_reseau(reseau, reseau.charges_pointe_kw, ["X"])


# ---------------------------------------------------------------------------------------------
# Générateur et API
# ---------------------------------------------------------------------------------------------

POSTES_HTB = [PosteHTB("P1", 42.00, 9.00, 30.0, {s: 0.6 + 0.4 * (s % 10) / 10 for s in range(1, 54)}),
              PosteHTB("P2", 42.08, 9.05, 12.0, {s: 0.8 for s in range(1, 54)})]
COMMUNES = [CommuneHTA("2A001", "Grande-Ville", 42.01, 9.01, 30000, 2000.0),   # découpée en quartiers
            CommuneHTA("2A002", "Bourg", 42.05, 8.95, 2500, 1500.0),
            CommuneHTA("2A003", "Village-Haut", 41.95, 9.08, 120, 4000.0),
            CommuneHTA("2A004", "Hameau", 42.10, 9.10, 40, 3000.0),
            CommuneHTA("2A005", "Plaine", 42.09, 9.00, 900, 1200.0),
            CommuneHTA("2A006", "Col", 41.92, 8.93, 60, 5000.0)]
DEBUT = datetime(2027, 3, 10)


@pytest.fixture(scope="module")
def base_hta(tmp_path_factory) -> str:
    chemin = tmp_path_factory.mktemp("hta") / "bt.db"
    peupler_base(chemin, postes_htb=POSTES_HTB, debut=DEBUT, jours=2, communes=COMMUNES)
    return str(chemin)


def test_chaque_commune_desservie_et_chaque_depart_finit_sur_une_commune(base_hta: str) -> None:
    cx = sqlite3.connect(base_hta)
    desservies = {r[0] for r in cx.execute("SELECT DISTINCT commune_insee FROM ligne_hta")}
    assert desservies == {c.code_insee for c in COMMUNES}
    assert cx.execute("SELECT COUNT(*) FROM ligne_hta WHERE commune_insee IS NULL").fetchone()[0] == 0
    for (dep,) in cx.execute("SELECT id FROM depart_hta"):
        dernier = cx.execute("SELECT commune_insee FROM ligne_hta WHERE depart_id = ? ORDER BY ordre DESC LIMIT 1",
                             (dep,)).fetchone()[0]
        assert dernier is not None
    # La grande commune est découpée en quartiers, chacun en bout d'un départ distinct.
    quartiers = cx.execute("SELECT COUNT(*), COUNT(DISTINCT depart_id) FROM ligne_hta WHERE commune_insee = '2A001'"
                           ).fetchone()
    assert quartiers[0] >= 2


def test_generateur_valeurs_plausibles(base_hta: str) -> None:
    cx = sqlite3.connect(base_hta)
    cap_min, cap_max = cx.execute("SELECT MIN(capacite_mva), MAX(capacite_mva) FROM ligne_hta").fetchone()
    assert 3 < cap_min and cap_max < 30                                       # MVA, et non plus quelques kVA
    nb_lignes = cx.execute("SELECT COUNT(*) FROM ligne_hta").fetchone()[0]
    assert cx.execute("SELECT COUNT(*) FROM etat_ligne_hta").fetchone()[0] == nb_lignes * 48
    # Hors tension => ni tension ni courant ; indisponible seulement pendant un incident.
    assert cx.execute("SELECT COUNT(*) FROM etat_ligne_hta WHERE alimentee = 0 AND "
                      "(tension_kv IS NOT NULL OR intensite_a > 0)").fetchone()[0] == 0
    incidents = [{"ligne_id": r[0], "debut": r[1], "fin": r[2]}
                 for r in cx.execute("SELECT ligne_id, debut, fin FROM incident_hta")]
    for ts, ligne in cx.execute("SELECT ts, ligne_id FROM etat_ligne_hta WHERE disponible = 0"):
        assert ligne in hors_service_a(incidents, datetime.fromisoformat(ts))
    assert cx.execute("SELECT COUNT(*) FROM incident_hta WHERE clients_realimentes > clients_coupes").fetchone()[0] == 0
    # À la pointe, la tension baisse du poste source vers le bout de chaque départ.
    pointe = "2027-03-10T19:00"
    for (dep,) in cx.execute("SELECT id FROM depart_hta"):
        u = [r[0] for r in cx.execute(
            "SELECT e.tension_pu FROM ligne_hta l JOIN etat_ligne_hta e ON e.ligne_id = l.id "
            "WHERE l.depart_id = ? AND e.ts = ? AND e.alimentee = 1 AND e.en_secours = 0 ORDER BY l.ordre",
            (dep, pointe))]
        assert u == sorted(u, reverse=True), dep
    assert cx.execute("SELECT MIN(tension_pu) FROM etat_ligne_hta").fetchone()[0] >= 0.90


@pytest.fixture
def client_hta(base_hta: str, tmp_path):
    from fastapi.testclient import TestClient

    from backend.app.main import creer_app
    from backend.config import charger_config

    cfg = charger_config()
    cfg["paths"] = {**cfg["paths"], "database_bt": base_hta, "database": str(tmp_path / "absente.db"),
                    "database_historique": str(tmp_path / "h.db"), "database_simulation": str(tmp_path / "s.db"),
                    "database_meteo": str(tmp_path / "m.db")}
    cfg["api"] = {**cfg["api"], "api_key": ""}
    return TestClient(creer_app(cfg))


def test_api_tensions_contingence_n1(client_hta, base_hta: str) -> None:
    cx = sqlite3.connect(base_hta)
    dep, tete = cx.execute("SELECT depart_id, id FROM ligne_hta WHERE ordre = 1 ORDER BY id LIMIT 1").fetchone()

    profil = client_hta.get(f"/hta/departs/{dep}/tensions", params={"datetime": "2027-03-10T19:00"}).json()
    assert profil["troncons"][0]["troncon"] == tete
    assert profil["u_min_pu"] <= profil["troncons"][0]["tension_pu"] <= profil["consigne_pu"]

    rep = client_hta.post("/hta/contingence", json={"ligne_id": tete, "datetime": "2027-03-10T19:00"}).json()
    assert rep["coupure"]["clients"] > 0
    reprise = rep["reprise"]
    assert reprise["clients_realimentes"] + reprise["clients_toujours_coupes"] == rep["coupure"]["clients"]
    assert rep["statut"] in {"normal", "vigilance", "critique", "coupe"} and rep["message"]
    assert any(c["branche"] == tete and c["statut_apres"] == "hors_service" for c in rep["courants"])

    n1 = client_hta.get("/hta/n1", params={"datetime": "2027-03-10T19:00", "depart_id": dep}).json()
    assert {p["ligne_id"] for p in n1["pertes"]} == {t["troncon"] for t in profil["troncons"]}

    inconnu = {"ligne_id": "X", "datetime": "2027-03-10T19:00"}
    assert client_hta.post("/hta/contingence", json=inconnu).status_code == 404
    assert client_hta.get("/hta/n1", params={"datetime": "2027-03-10T19:00"}).status_code == 422
