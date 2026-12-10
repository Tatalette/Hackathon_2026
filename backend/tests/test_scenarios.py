"""Catastrophes simulées, base de simulation et circulation (réseau jouet de conftest)."""

import sqlite3

from backend.app.services.circulation import ServiceCirculation
from backend.core.catastrophe import distance_point_segment_km, lignes_incendie, postes_inondation

DATE = "2027-01-02T12:00:00"


def test_geometrie():
    # Point au milieu d'un segment horizontal : distance nulle ; à 0,1° de latitude au-dessus : ~11 km
    assert distance_point_segment_km(42.0, 9.1, (42.0, 9.0), (42.0, 9.2)) < 0.01
    assert 11 < distance_point_segment_km(42.1, 9.1, (42.0, 9.0), (42.0, 9.2)) < 11.3


def test_incendie_et_inondation(reseau):
    lignes = {o.element.id for o in lignes_incendie(reseau, (41.95, 9.25), 3)}
    assert lignes == {"B-D"}
    postes = [o.element for o in postes_inondation(reseau, (42.0, 9.2), 1)]
    assert [(e.type.value, e.id) for e in postes] == [("jeu_de_barres", "B")]


def test_circulation_estimation_et_penalite():
    cfg = {"mode": "estimation", "vitesse_kmh": 60, "sinuosite": 1.0, "penalite_zone": 2.0,
           "centres_intervention": {"Base1": [42.0, 9.0], "Base2": [42.0, 9.5]}}
    service = ServiceCirculation(cfg)
    hors_zone = service.trajet("P", (42.0, 9.1), centre=(41.0, 8.0), rayon_km=5)
    assert hors_zone.depart == "Base1" and not hors_zone.zone_sinistree
    # Base1 est dans la zone sinistrée : on part de Base2, et la durée est pénalisée
    dans_zone = service.trajet("P", (42.0, 9.1), centre=(42.0, 9.05), rayon_km=10)
    assert dans_zone.depart == "Base2" and dans_zone.zone_sinistree
    assert dans_zone.duree_min == round(dans_zone.distance_km / 60 * 60 * 2.0)


def test_api_inondation_enregistree(client):
    r = client.post("/scenarios", json={"type": "inondation", "lieu": "42.0,9.2", "rayon_km": 1,
                                        "date_heure": DATE}).json()
    assert r["resume"]["postes_coupes"] == ["B", "D"]
    assert r["ouvrages_perdus"][0]["element_id"] == "B"
    assert {t["poste_id"] for t in r["trajets"]} == {"B", "D"}
    liste = client.get("/scenarios").json()
    assert liste[0]["id"] == r["scenario"]["id"] and liste[0]["nb_postes_coupes"] == 2
    assert client.get(f"/scenarios/{r['scenario']['id']}").json()["resume"] == r["resume"]


def test_api_tempete_simulee(client):
    r = client.post("/scenarios", json={"type": "tempete", "lieu": "42.0,9.15", "intensite": 220, "rayon_km": 15,
                                        "date_heure": DATE}).json()
    assert r["resume"]["nb_ouvrages_perdus"] > 0
    assert r["analyse"]["trajectoire"]  # trajectoire du centre pour la carte


def test_api_erreurs(client):
    assert client.post("/scenarios", json={"type": "seisme", "lieu": "Bastia"}).status_code == 422
    r = client.post("/scenarios", json={"type": "incendie", "lieu": "Atlantide"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "LIEU_INCONNU"
    assert client.get("/scenarios/999").status_code == 404



def test_reseau_du_mode_simulation_enregistre_dans_la_base_de_simulation(client, tmp_path):
    assert client.get("/simulation/reseau").json() is None
    reseau = {
        "postes": [{"id": "S", "name": "Source", "lon": 9.0, "lat": 42.0, "is_source": True},
                   {"id": "Sim1", "name": "Nouveau poste 1", "lon": 9.2, "lat": 42.1, "is_source": False}],
        "lignes": [{"id": "S-Sim1", "poste_a": "S", "poste_b": "Sim1", "hors_service": True, "origine": None},
                   {"id": "Sim1-S", "poste_a": "Sim1", "poste_b": "S", "hors_service": None,
                    "origine": {"kind": "ligne", "tension_kv": 90}}],
        "groupes": [{"id": "GESim1", "nom": "Groupe fictif 1", "poste_htb_id": "Sim1", "puissance_kw": 1000,
                     "lat": 42.08, "lon": 9.23}],
    }
    r = client.put("/simulation/reseau", json=reseau)
    assert r.status_code == 200 and r.json()["lignes"] == 2
    lu = client.get("/simulation/reseau").json()
    assert {k: lu[k] for k in ("postes", "lignes", "groupes")} == reseau
    # Écrit dans simulation.db, jamais dans la base réelle
    with sqlite3.connect(tmp_path / "simulation.db") as cx:
        assert cx.execute("SELECT COUNT(*) FROM sim_poste").fetchone()[0] == 2
    with sqlite3.connect(tmp_path / "jouet.db") as cx:
        assert not cx.execute("SELECT 1 FROM sqlite_master WHERE name = 'sim_poste'").fetchall()
    # Ligne vers un poste absent : refusée, l'enregistrement précédent est conservé
    invalide = {**reseau, "lignes": [{"id": "S-X", "poste_a": "S", "poste_b": "X"}]}
    assert client.put("/simulation/reseau", json=invalide).status_code == 422
    assert len(client.get("/simulation/reseau").json()["lignes"]) == 2
    assert client.delete("/simulation/reseau").json() == {"status": "ok"}
    assert client.get("/simulation/reseau").json() is None
