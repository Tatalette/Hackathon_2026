"""Tests des instantanés (snapshots) et de la comparaison multicritère."""

DATE_A = "2027-01-02T12:00:00"
DATE_B = "2027-01-06T12:00:00"  # pendant le chantier S-C


def test_cycle_complet_instantane(client):
    """Capture, liste, lecture, suppression."""
    r = client.post("/snapshots", json={"datetime": DATE_A, "label": "ref", "auteur": "test"}).json()
    assert "id" in r and r["label"] == "ref"
    iid = r["id"]

    liste = client.get("/snapshots").json()
    assert any(s["id"] == iid for s in liste)

    detail = client.get(f"/snapshots/{iid}").json()
    assert detail["label"] == "ref"
    assert "etat" in detail and "lignes" in detail["etat"]["etat"]

    client.delete(f"/snapshots/{iid}")
    assert client.get(f"/snapshots/{iid}").status_code == 404


def test_instantane_introuvable(client):
    assert client.get("/snapshots/99999").status_code == 404
    assert client.delete("/snapshots/99999").status_code == 404


def test_comparaison_multicritere(client):
    a = client.post("/snapshots", json={"datetime": DATE_A, "label": "normal"}).json()
    b = client.post("/snapshots", json={"datetime": DATE_B, "label": "chantier"}).json()
    c = client.post("/snapshots/compare", json={"id_a": a["id"], "id_b": b["id"]}).json()
    assert "resume" in c
    assert c["resume"]["nb_lignes_changees"] >= 1
    assert any(lg["id"] == "S-C" for lg in c["lignes_changees"])


def test_export_json(client):
    a = client.post("/snapshots", json={"datetime": DATE_A}).json()
    b = client.post("/snapshots", json={"datetime": DATE_B}).json()
    r = client.post("/snapshots/compare/export", json={"id_a": a["id"], "id_b": b["id"], "format": "json"})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/json")


def test_export_csv(client):
    a = client.post("/snapshots", json={"datetime": DATE_A}).json()
    b = client.post("/snapshots", json={"datetime": DATE_B}).json()
    r = client.post("/snapshots/compare/export", json={"id_a": a["id"], "id_b": b["id"], "format": "csv"})
    assert r.status_code == 200
    assert "text/csv" in r.headers["content-type"]


def test_export_html(client):
    a = client.post("/snapshots", json={"datetime": DATE_A}).json()
    b = client.post("/snapshots", json={"datetime": DATE_B}).json()
    r = client.post("/snapshots/compare/export", json={"id_a": a["id"], "id_b": b["id"], "format": "html"})
    assert r.status_code == 200
    assert b"<!DOCTYPE html>" in r.content


def test_export_xlsx(client):
    a = client.post("/snapshots", json={"datetime": DATE_A}).json()
    b = client.post("/snapshots", json={"datetime": DATE_B}).json()
    r = client.post("/snapshots/compare/export", json={"id_a": a["id"], "id_b": b["id"], "format": "xlsx"})
    assert r.status_code == 200
    assert r.content[:4] == b"PK\x03\x04"  # ZIP/OOXML signature


def test_export_docx(client):
    a = client.post("/snapshots", json={"datetime": DATE_A}).json()
    b = client.post("/snapshots", json={"datetime": DATE_B}).json()
    r = client.post("/snapshots/compare/export", json={"id_a": a["id"], "id_b": b["id"], "format": "docx"})
    assert r.status_code == 200
    assert r.content[:4] == b"PK\x03\x04"


def test_instantane_avec_consignations(client):
    r = client.post("/snapshots", json={
        "datetime": DATE_A, "label": "sim", "consignations": [{"type": "ligne", "id": "S-C"}]}).json()
    detail = client.get(f"/snapshots/{r['id']}").json()
    assert len(detail["consignations"]) == 1
    assert detail["consignations"][0]["id"] == "S-C"
