"""Comparaison de deux états : périodes, tableau, CSV, ODT et route d'export (base jouet)."""

import io
import sqlite3
import zipfile
from datetime import datetime
from xml.etree import ElementTree

import pytest

from backend.core.comparaison import LigneComparaison, colonnes_temps, heures, tableau
from backend.core.export_tableau import csv_comparaison, odt_comparaison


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


def test_odt_valide_et_colore():
    contenu = odt_comparaison("Comparaison", ["détail"], ["Heure", "État 1", "État 2", "Différence"], LIGNES)
    with zipfile.ZipFile(io.BytesIO(contenu)) as z:
        premier = z.infolist()[0]
        assert premier.filename == "mimetype" and premier.compress_type == zipfile.ZIP_STORED
        assert z.read("mimetype") == b"application/vnd.oasis.opendocument.text"
        xml = z.read("content.xml").decode()
        ElementTree.fromstring(xml)                               # XML bien formé
        ElementTree.fromstring(z.read("styles.xml"))
    # Différence : rouge si négative, vert si positive, blanc si nulle ou absente
    styles = [s.split('"')[0] for s in xml.split('table:style-name="')[1:]
              if s.startswith("Cellule") and not s.startswith('Cellule"')]
    assert styles[-4:] == ["CelluleNegative", "CellulePositive", "CelluleNulle", "CelluleNulle"]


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
    rep = client.post("/compare/export", json={**corps, "format": "odt", "periode": "semaine"})
    assert rep.headers["content-type"] == "application/vnd.oasis.opendocument.text"
    corps_hors = {**corps, "etats": [corps["etats"][0], {"nom": "État 2", "date": "2024-06-01T00:00:00"}]}
    lignes = client.post("/compare/export", json=corps_hors).content.decode("utf-8-sig").splitlines()
    assert lignes[1].endswith(";;")                                # hors des séries : vide
    assert client.post("/compare/export", json={**corps, "periode": "annee"}).status_code == 422
