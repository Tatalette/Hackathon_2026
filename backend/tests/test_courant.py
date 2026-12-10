"""Courant : le moteur LLM est désactivé par défaut et sa requête est validée par le schéma."""

FAITS = {"date_etat": "2025-03-14T10:00:00", "nb_postes": 36, "liaisons_par_tension_kv": {"90": 43},
         "hors_service": [{"nom": "Corte – Vivario", "etat": "Consignée"}],
         "seuils_rafales_kmh": {"vigilance": 70, "critique": 100},
         "rafales_demain": [{"nom": "Calvi – L'Île-Rousse", "kmh": 104}], "communes_des_postes": ["Calvi", "Corte"]}


def test_spec_inactive_par_defaut(client, monkeypatch):
    monkeypatch.delenv("COURANT_LLM_ACTIF", raising=False)
    r = client.post("/courant/spec", json={"question": "Et le vent demain ?", "faits": FAITS})
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "COURANT_LLM_INACTIF"


def test_spec_requete_invalide(client):
    r = client.post("/courant/spec", json={"question": "", "faits": FAITS})
    assert r.status_code == 422

