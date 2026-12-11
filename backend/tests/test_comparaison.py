"""Comparaison de deux états : périodes, tableau, CSV, ODS et route d'export (base jouet)."""

import io
import sqlite3
import zipfile
from datetime import datetime
from xml.etree import ElementTree

import pytest

from backend.core.comparaison import LigneComparaison, colonnes_temps, heures, postes_alimentes_simules, tableau
from backend.core.export_tableau import csv_comparaison, ods_comparaison


def test_periodes_a_compter_de_0_h_du_jour():
    jour = heures(datetime(2025, 3, 12, 14, 30), "jour")
    assert (jour[0], len(jour)) == (datetime(2025, 3, 12), 24)
    assert len(heures(datetime(2025, 3, 12), "semaine")) == 7 * 24
    assert len(heures(datetime(2025, 3, 12), "mois")) == 31 * 24          # 12/03 → 12/04
    assert len(heures(datetime(2025, 1, 31), "mois")) == 28 * 24          # 31/01 → 28/02
    assert len(heures(datetime(2025, 12, 15), "mois")) == 31 * 24         # 15/12 → 15/01
    with pytest.raises(ValueError):
        heures(datetime(2025, 1, 1), "annee")


def test_tableau_colonnes_et_difference():
    assert colonnes_temps("mois") == ["Semaine", "Jour", "Heure"]
    lignes = tableau("mois", [10.0] * 200, [12.0] * 197 + [None, 10.0, 8.0, 9.0])
    assert lignes[0].reperes == ("Semaine 1", "Jour 1", "00:00") and lignes[0].difference == 2.0
    assert lignes[7 * 24].reperes == ("Semaine 2", "Jour 8", "00:00")
    assert lignes[197].difference is None                    # valeur absente
    assert lignes[198].difference == 0.0 and lignes[200].valeur_1 is None   # périodes de longueurs différentes
    assert len(lignes) == 201
    assert tableau("semaine", [1.0] * 25, [1.0] * 25)[24].reperes == ("Jour 2", "00:00")


LIGNES = [LigneComparaison(("00:00",), 10.0, 7.5), LigneComparaison(("01:00",), 10.0, 12.25),
          LigneComparaison(("02:00",), 10.0, 10.0), LigneComparaison(("03:00",), None, 3.0)]


def test_csv_sans_couleur_a_la_francaise():
    texte = csv_comparaison(["Heure", "État 1", "État 2", "Différence"], LIGNES).decode("utf-8")
    assert texte.startswith("﻿Heure;État 1;État 2;Différence\r\n")
    assert "00:00;10,00;7,50;-2,50" in texte and "03:00;;3,00;\r\n" in texte


def test_ods_valide_et_colore():
    contenu = ods_comparaison("Comparaison", ["détail"], ["Heure", "État 1", "État 2", "Différence"], LIGNES)
    with zipfile.ZipFile(io.BytesIO(contenu)) as z:
        premier = z.infolist()[0]
        assert premier.filename == "mimetype" and premier.compress_type == zipfile.ZIP_STORED
        assert z.read("mimetype") == b"application/vnd.oasis.opendocument.spreadsheet"
        xml = z.read("content.xml").decode()
        ElementTree.fromstring(xml)                               # XML bien formé
        ElementTree.fromstring(z.read("styles.xml"))
    # Différence : rouge si négative, vert si positive, blanc si nulle ou absente
    styles = [s.split('"')[0] for s in xml.split('table:style-name="')[1:]
              if s.startswith("Cellule") and not s.startswith('Cellule"')]
    assert styles[-4:] == ["CelluleNegative", "CellulePositive", "CelluleNulle", "CelluleNulle"]
    # Classeur : feuille du tableau, puis feuille des informations ; nombres réels à deux décimales
    assert "<office:spreadsheet>" in xml and 'table:name="Comparaison"' in xml
    assert 'table:name="Informations"' in xml and 'number:decimal-places="2"' in xml
    assert 'office:value-type="float" office:value="-2.5"' in xml


def test_api_export(client, tmp_path):
    # B-D consignée le 05/01 de 8 h à 17 h : D (20 MW) est coupé, la conso alimentée baisse.
    with sqlite3.connect(tmp_path / "jouet.db") as cx:
        cx.execute("INSERT INTO consignation_manuelle(element_type, element_id, debut, fin, motif) "
                   "VALUES ('ligne', 'B-D', '2027-01-05T08:00:00', '2027-01-05T17:00:00', 'test')")
    corps = {"etats": [{"nom": "État 1", "date": "2027-01-02T15:00:00"},
                       {"nom": "État 2", "date": "2027-01-05T09:00:00"}], "periode": "jour", "format": "csv"}
    rep = client.post("/compare/export", json=corps)
    assert rep.status_code == 200 and rep.headers["content-type"].startswith("text/csv")
    assert 'filename="comparaison_jour_2027-01-02_2027-01-05.csv"' in rep.headers["content-disposition"]
    lignes = rep.content.decode("utf-8-sig").splitlines()
    assert lignes[0] == "Heure;État 1;État 2;Différence" and len(lignes) == 25
    _, v1, _, diff = lignes[1 + 12].split(";")                  # 12:00
    assert float(v1.replace(",", ".")) > 0 and diff.startswith("-")
    assert lignes[1 + 6].endswith(";0,00")                       # 06:00 : même conso, D alimenté
    rep = client.post("/compare/export", json={**corps, "format": "ods", "periode": "semaine"})
    assert rep.headers["content-type"] == "application/vnd.oasis.opendocument.spreadsheet"
    corps_hors = {**corps, "etats": [corps["etats"][0], {"nom": "État 2", "date": "2024-06-01T00:00:00"}]}
    lignes = client.post("/compare/export", json=corps_hors).content.decode("utf-8-sig").splitlines()
    assert lignes[1].endswith(";;")                                # hors des séries : vide
    assert client.post("/compare/export", json={**corps, "periode": "annee"}).status_code == 422


POSTES_SIM = [{"id": p, "name": p, "lon": 9.0, "lat": 42.0, "is_source": p == "S"} for p in "SABCD"]


def lignes_sim(**forcees):
    lignes = [{"id": n, "poste_a": n[0], "poste_b": n[2], "hors_service": None, "origine": None}
              for n in ["S-A_A", "S-A_B", "A-B", "S-C", "C-B", "B-D"]]
    return [{**lg, "hors_service": forcees.get(lg["id"].replace("-", "_"), lg["hors_service"])} for lg in lignes]


def test_postes_alimentes_du_reseau_simule():
    tous = set("SABCD")
    assert postes_alimentes_simules(POSTES_SIM, lignes_sim(), set()) == tous
    # Ligne forcée hors service : D, en antenne, est coupé.
    assert postes_alimentes_simules(POSTES_SIM, lignes_sim(B_D=True), set()) == tous - {"D"}
    # Ligne non forcée : suit l'état réel du moment ; forcée en service : l'emporte sur le réel.
    assert postes_alimentes_simules(POSTES_SIM, lignes_sim(), {"B-D"}) == tous - {"D"}
    assert postes_alimentes_simules(POSTES_SIM, lignes_sim(B_D=False), {"B-D"}) == tous
    # Poste et ligne ajoutés en simulation : alimentés par le réseau.
    postes = [*POSTES_SIM, {"id": "Sim1", "name": "Nouveau", "lon": 9.4, "lat": 41.8, "is_source": False}]
    lignes = [*lignes_sim(), {"id": "D-Sim1", "poste_a": "D", "poste_b": "Sim1", "hors_service": None}]
    assert "Sim1" in postes_alimentes_simules(postes, lignes, set())
    # Jeu de barres de B hors service : B et D coupés.
    assert postes_alimentes_simules(POSTES_SIM, lignes_sim(), set(), frozenset({"B"})) == {"S", "A", "C"}


def test_api_export_reseau_simule(client):
    corps = {"etats": [{"nom": "État 1", "date": "2027-01-02T15:00:00"},
                       {"nom": "État 2", "date": "2027-01-02T15:00:00", "simulation": True}],
             "periode": "jour", "format": "csv"}
    # Aucun réseau simulé (jamais modifié) : l'état simulation est calculé sur le réseau réel.
    rep = client.post("/compare/export", json=corps)
    assert rep.status_code == 200
    assert all(ligne.endswith(";0,00") for ligne in rep.content.decode("utf-8-sig").splitlines()[1:])
    # Réseau simulé envoyé par l'interface : B-D hors service, D (en antenne) n'est plus alimenté.
    envoye = {"postes": POSTES_SIM, "lignes": lignes_sim(B_D=True)}
    avec = {**corps, "etats": [corps["etats"][0], {**corps["etats"][1], "reseau": envoye}]}
    lignes = client.post("/compare/export", json=avec).content.decode("utf-8-sig").splitlines()
    assert all(ligne.split(";")[3].startswith("-") for ligne in lignes[1:])
    # Sans réseau envoyé : celui enregistré par le mode simulation.
    reseau = {"postes": POSTES_SIM, "lignes": lignes_sim(B_D=True), "groupes": []}
    assert client.put("/simulation/reseau", json=reseau).status_code == 200
    lignes = client.post("/compare/export", json=corps).content.decode("utf-8-sig").splitlines()
    assert all(ligne.split(";")[3].startswith("-") for ligne in lignes[1:])
    # Même date, même réseau réel des deux côtés : aucune différence.
    sans = {**corps, "etats": [corps["etats"][0], {**corps["etats"][1], "simulation": False}]}
    lignes = client.post("/compare/export", json=sans).content.decode("utf-8-sig").splitlines()
    assert all(ligne.endswith(";0,00") for ligne in lignes[1:])
    ods = client.post("/compare/export", json={**corps, "format": "ods"}).content
    with zipfile.ZipFile(io.BytesIO(ods)) as z:
        assert "État 2 : réseau simulé" in z.read("content.xml").decode()
