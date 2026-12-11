"""Tests d'intégration de l'API sur la base jouet."""

CHANTIER = "2027-01-06T12:00:00"


def test_network_geojson(client):
    g = client.get("/network").json()
    assert g["type"] == "FeatureCollection" and len(g["features"]) == 5 + 6


def test_state_avec_evenement(client):
    s = client.get("/network/state", params={"datetime": CHANTIER}).json()
    etats = {lg["id"]: (lg["etat"], lg["origine"]) for lg in s["lignes"]}
    assert etats["S-C"] == ("consigne", "evenement")


def test_simulation_alertes_creees_par_le_chantier(client):
    r = client.post("/simulation", json={"datetime": CHANTIER}).json()
    alerte = next(a for a in r["alertes"] if a["id"] == "N1-A-B")
    assert alerte["niveau"] == "critique" and alerte["due_aux_consignations"]
    assert alerte["contraintes"][0]["texte"] == "Contrainte fictive de test"


def test_seconde_perte(client):
    r = client.post("/simulation/second-loss", json={
        "datetime": "2027-01-02T12:00:00", "consignations": [{"type": "ligne", "id": "S-C"}],
        "perte": {"type": "ligne", "id": "A-B"}}).json()
    assert r["n1"]["postes_non_alimentes"] == ["B", "C", "D"]


def test_erreurs(client):
    hors_plage = client.post("/simulation", json={"datetime": "2024-06-01T00:00:00"})
    assert hors_plage.status_code == 422 and hors_plage.json()["error"]["code"] == "DATE_HORS_PLAGE"
    inconnu = client.post("/simulation", json={"datetime": CHANTIER, "consignations": [{"type": "ligne", "id": "X-Y"}]})
    assert inconnu.status_code == 404
    injection = client.post("/simulation", json={"datetime": CHANTIER,
                                                 "consignations": [{"type": "ligne", "id": "<script>"}]})
    assert injection.status_code == 422


def test_compare_et_events(client):
    c = client.post("/compare", json={"a": {"datetime": "2027-01-02T12:00:00"}, "b": {"datetime": CHANTIER}}).json()
    assert c["lignes_changees"] == [{"id": "S-C", "etat_a": "disponible", "etat_b": "consigne"}]
    assert len(client.get("/events").json()["evenements"]) == 1


def test_frise_des_risques(client):
    frise = client.get("/timeline/risks", params={"source": "prev"}).json()
    chantier = [s for s in frise if s["lignes_indisponibles"] == ["S-C"]]
    assert chantier and chantier[0]["niveau_max"] == "critique"


def test_rapport_docx_et_html(client):
    r = client.post("/reports", json={"datetime": CHANTIER, "type": "futur", "formats": ["docx", "html"]}).json()
    assert {f["format"] for f in r["fichiers"]} == {"docx", "html"}
    assert client.get(r["fichiers"][0]["url"]).status_code == 200
    assert client.get("/reports/..%2Fconfig.yaml").status_code in (400, 404)


def test_contrat_front(client):
    """Clés attendues par src/types/api.ts du frontend."""
    ui = client.get("/config/ui").json()
    assert {"states", "poste_status", "secours_status", "alert_levels", "thresholds"} <= ui.keys()
    assert {"disponible", "consigne", "indisponible", "special"} <= ui["states"].keys()
    assert set(ui["poste_status"]) == {"alimente", "risque_n1", "non_alimente"}
    assert all(isinstance(v, (int, float)) for v in ui["thresholds"].values())
    assert all(f["geometry"] is not None for f in client.get("/network").json()["features"])
    etat = client.get("/network/state", params={"datetime": CHANTIER}).json()
    postes = {p["id"]: p["statut"] for p in etat["postes"]}
    assert postes["S"] == "alimente" and postes["D"] == "risque_n1"


def test_cout_lignes(client):
    r = client.post("/simulation/cout-lignes", json={"lignes": [
        {"id": "Sim1-Sim2", "poste_a": {"lat": 42.0, "lon": 9.0}, "poste_b": {"lat": 42.1, "lon": 9.0}}]})
    assert r.status_code == 200
    lg = r.json()["lignes"][0]
    assert 13 < lg["longueur_km"] < 14  # 11,1 km à vol d'oiseau × 1,2
    assert lg["cout_aerien_eur"] < lg["cout_souterrain_eur"]
    assert lg["cellules_eur"] == 1_800_000
    invalide = client.post("/simulation/cout-lignes", json={"lignes": [
        {"id": "<x>", "poste_a": {"lat": 42, "lon": 9}, "poste_b": {"lat": 99, "lon": 9}}]})
    assert invalide.status_code == 422


def test_jours_consignes(client):
    r = client.get("/timeline/consignations").json()
    jours, indisponibles = r["jours"], r["indisponibles"]
    assert "2027-01-06" in jours  # chantier S-C de la base jouet
    assert jours == sorted(set(jours)) and indisponibles == sorted(set(indisponibles))
    assert not set(jours) & set(indisponibles)  # un jour consigné n'est pas compté deux fois


def test_consignations_saisies(client):
    date = "2027-01-02T12:00:00"
    etat = {lg["id"]: lg["etat"] for lg in client.get("/network/state", params={"datetime": date}).json()["lignes"]}
    assert etat["A-B"] == "disponible"
    cree = client.post("/consignations", json={"ligne_id": "A-B", "debut": "2027-01-02T08:30:00",
                                               "fin": "2027-01-02T17:00:00", "motif": "Élagage"})
    assert cree.status_code == 201
    c = cree.json()
    assert c["debut"] == "2027-01-02T08:00:00" and c["motif"] == "Élagage"  # arrondi à l'heure
    assert [x["id"] for x in client.get("/consignations").json()] == [c["id"]]
    lignes = client.get("/network/state", params={"datetime": date}).json()["lignes"]
    a_b = next(lg for lg in lignes if lg["id"] == "A-B")
    assert (a_b["etat"], a_b["origine"]) == ("consigne", "manuel")
    assert "2027-01-02" in client.get("/timeline/consignations").json()["jours"]
    # erreurs : ligne inconnue, période inversée, suppression d'un numéro absent
    assert client.post("/consignations", json={"ligne_id": "X-Y", "debut": date, "fin": date}).status_code == 404
    assert client.post("/consignations", json={"ligne_id": "A-B", "debut": "2027-01-03T00:00:00",
                                               "fin": "2027-01-02T00:00:00"}).status_code == 422
    assert client.delete(f"/consignations/{c['id']}").status_code == 204
    assert client.delete(f"/consignations/{c['id']}").status_code == 404
    etat = {lg["id"]: lg["etat"] for lg in client.get("/network/state", params={"datetime": date}).json()["lignes"]}
    assert etat["A-B"] == "disponible"
