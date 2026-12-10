"""Migrations, vues, consignations manuelles, CSV et jeu de démonstration."""

import sqlite3
from pathlib import Path

import pandas as pd

from backend.config import charger_config
from backend.data.csv_io import exporter, importer
from backend.data.db import appliquer_migrations, migrations_disponibles, version_schema
from backend.data.demo import anonymiser, noms_non_anonymes
from backend.data.importer import charger_base

from .conftest import donnees_jouet


def base_jouet(tmp_path: Path) -> sqlite3.Connection:
    cx = sqlite3.connect(tmp_path / "jouet.db")
    charger_base(cx, donnees_jouet())
    return cx


def test_migrations_appliquees_une_seule_fois(tmp_path):
    cx = base_jouet(tmp_path)
    assert version_schema(cx) == [f.name for f in migrations_disponibles()]
    assert appliquer_migrations(cx) == []  # idempotent


def test_vues(tmp_path):
    cx = base_jouet(tmp_path)
    indispo = cx.execute("SELECT ligne_id, debut, fin, nb_heures, origine FROM v_indisponibilites").fetchall()
    assert indispo == [("S-C", "2027-01-05T08:00:00", "2027-01-07T17:00:00", 58, "evenement")]
    marge = dict(cx.execute("SELECT poste, marge_hiver_mw FROM v_postes_secours_marge").fetchall())
    assert marge["D"] == -5.0


def test_consignation_manuelle_conservee_et_prise_en_compte(tmp_path, client):
    # La base du client est dans tmp_path/jouet.db (cf. conftest)
    with sqlite3.connect(tmp_path / "jouet.db") as cx:
        cx.execute("INSERT INTO consignation_manuelle(element_type, element_id, debut, fin, motif) "
                   "VALUES ('ligne', 'A-B', '2027-01-02T00:00:00', '2027-01-02T23:00:00', 'test')")
        charger_base(cx, donnees_jouet())  # un réimport ne doit pas l'effacer
        assert cx.execute("SELECT COUNT(*) FROM consignation_manuelle").fetchone()[0] == 1
    etat = client.get("/network/state", params={"datetime": "2027-01-02T12:00:00"}).json()
    ab = next(lg for lg in etat["lignes"] if lg["id"] == "A-B")
    assert (ab["etat"], ab["origine"]) == ("consigne", "manuel")


def test_csv_aller_retour_et_validation(tmp_path):
    cx = base_jouet(tmp_path)
    exporter(cx, tmp_path / "csv", ["limite_reprise"])
    fichier = tmp_path / "csv" / "limite_reprise.csv"
    assert importer(cx, "limite_reprise", fichier) == (4, [])
    df = pd.read_csv(fichier, sep=";", encoding="utf-8-sig")
    df.loc[0, "saison"] = "printemps"
    df.loc[1, "poste_id"] = "Inconnu"
    df.to_csv(fichier, sep=";", index=False, encoding="utf-8-sig")
    nb, erreurs = importer(cx, "limite_reprise", fichier)
    assert len(erreurs) == 2
    assert cx.execute("SELECT COUNT(*) FROM limite_reprise").fetchone()[0] == 4  # rien n'a été écrit


def test_anonymisation_demo():
    cfg = charger_config()
    f, c = cfg["excel"]["sheets"], cfg["excel"]["columns"]
    cfg["data_corrections"] = {"station_aliases": {}}
    feuilles = {
        f["postes"]: pd.DataFrame({c["poste_id"]: ["Poste1", "Poste2"], c["lat"]: [42.0, 42.1], c["lon"]: [9.0, 9.1]}),
        f["lignes"]: pd.DataFrame({c["ligne_id"]: ["Poste1-Poste2", "NomReel-Poste2"]}),
        f["dispo_histo"]: pd.DataFrame({c["timestamp"]: ["2025-01-01"], "NomReel-Poste2": [1]}),
        f["dispo_prev"]: pd.DataFrame({c["timestamp"]: ["2027-01-01"], "NomReel-Poste2": [1]}),
        f["transits"]: pd.DataFrame({c["timestamp"]: ["2025-01-01"], "NomReel-Poste2": [5.0]}),
        f["evenements"]: pd.DataFrame({c["evenement_ligne"]: ["NomReel-Poste2"]}),
        f["contraintes"]: pd.DataFrame({c["contrainte_ligne"]: ["NomReel-Poste2"], c["contrainte_numero"]: [1],
                                        c["contrainte_texte"]: ["texte d'origine"]}),
        f["conso"]: pd.DataFrame([["x", None], [None, 1], [None, 1], [None, "NomReel"], [1, 2.0]]),
    }
    demo, renommage = anonymiser(feuilles, cfg)
    assert renommage == {"NomReel": "Poste3"}
    assert noms_non_anonymes(demo, cfg) == set()
    assert "NomReel" not in demo[f["dispo_prev"]].columns.str.cat()
    assert demo[f["postes"]][c["lat"]].iloc[0] != 42.0  # coordonnées décalées


def test_annee_fictive_copie_de_l_historique(tmp_path):
    from backend.data.annees_fictives import generer_annees_fictives
    from backend.data.db import creer_schema

    cx = sqlite3.connect(tmp_path / "historique.db")
    creer_schema(cx, "historique")
    cx.executemany("INSERT INTO dispo (ts, ligne_id, source, valeur) VALUES (?, ?, 'histo', ?)",
                   [("2025-01-01T00:00:00", "A-B", 1), ("2025-06-15T13:00:00", "A-B", 0),
                    ("2025-12-31T23:00:00", "S-C", 0)])
    cx.executemany("INSERT INTO transit (ts, ligne_id, mw) VALUES (?, ?, ?)",
                   [("2025-06-15T13:00:00", "A-B", 42.0)])
    cx.commit()
    for _ in range(2):  # idempotent : la seconde génération remplace la première
        assert generer_annees_fictives(cx, {2026: 2025}) == {2026: {"dispo": 3, "transit": 1}}
    assert cx.execute("SELECT ts, ligne_id, valeur FROM dispo WHERE ts >= '2026' ORDER BY ts").fetchall() == [
        ("2026-01-01T00:00:00", "A-B", 1), ("2026-06-15T13:00:00", "A-B", 0), ("2026-12-31T23:00:00", "S-C", 0)]
    assert cx.execute("SELECT ts, mw FROM transit WHERE ts >= '2026'").fetchall() == [("2026-06-15T13:00:00", 42.0)]
    assert cx.execute("SELECT COUNT(*) FROM dispo WHERE ts < '2026'").fetchone()[0] == 3  # 2025 intacte


def test_annee_fictive_servie_par_la_serie_historique():
    from datetime import datetime

    from backend.app.services.reseau import ServiceReseau

    cfg = charger_config()
    service = ServiceReseau.__new__(ServiceReseau)
    service.cfg = cfg
    assert service.source_pour(datetime(2026, 3, 14, 10)) == "histo"
    assert service.source_pour(datetime(2025, 3, 14, 10)) == "histo"
    assert service.source_pour(datetime(2027, 3, 14, 10)) == "prev"
