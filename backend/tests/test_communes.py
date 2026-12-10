"""Communes : conversion de la réponse geo.api.gouv.fr, stockage, recherche et API."""

from __future__ import annotations

import sqlite3

import httpx

from backend.data.communes import ClientGeoApi, CommunesRepository, convertir, enregistrer, normaliser
from backend.data.db import appliquer_migrations

BRUT = [
    {"nom": "Ajaccio", "code": "2A004", "codesPostaux": ["20000", "20090"], "population": 76320,
     "surface": 8248.58, "codeDepartement": "2A",
     "centre": {"type": "Point", "coordinates": [8.7058, 41.9228]},
     "mairie": {"type": "Point", "coordinates": [8.7391, 41.9194]}},
    {"nom": "Évisa", "code": "2A108", "codesPostaux": ["20126"], "population": 220, "surface": 4500.0,
     "codeDepartement": "2A", "centre": {"type": "Point", "coordinates": [8.80, 42.25]}},
    {"nom": "Bastia", "code": "2B033", "codesPostaux": ["20200", "20600"], "population": 48500,
     "codeDepartement": "2B", "mairie": {"type": "Point", "coordinates": [9.45, 42.70]}},
    {"nom": "Penta-di-Casinca", "code": "2B207", "codesPostaux": ["20213"], "population": 3800,
     "codeDepartement": "2B", "mairie": {"type": "Point", "coordinates": [9.459, 42.462]}},
    {"nom": "Sans position", "code": "2B999", "codeDepartement": "2B"},
]


def _repo(tmp_path) -> CommunesRepository:
    base = tmp_path / "communes.db"
    with sqlite3.connect(base) as cx:
        appliquer_migrations(cx)
        communes, ignorees = convertir(BRUT)
        assert ignorees == 1
        enregistrer(cx, communes)

    def ouvrir() -> sqlite3.Connection:
        cx = sqlite3.connect(base)
        cx.row_factory = sqlite3.Row
        return cx

    return CommunesRepository(ouvrir)


def test_normaliser() -> None:
    assert normaliser("Penta-di-Casinca") == "penta di casinca"
    assert normaliser("  Évisa ") == "evisa"
    assert normaliser("L’Île-Rousse") == "l ile rousse"


def test_position_mairie_puis_centre() -> None:
    communes, _ = convertir(BRUT)
    par_code = {c.code_insee: c for c in communes}
    assert (par_code["2A004"].lat, par_code["2A004"].lon) == (41.9194, 8.7391)  # mairie
    assert (par_code["2A004"].centre_lat, par_code["2A004"].centre_lon) == (41.9228, 8.7058)
    assert (par_code["2A108"].lat, par_code["2A108"].lon) == (42.25, 8.80)  # pas de mairie : centre


def test_lister_et_filtrer(tmp_path) -> None:
    repo = _repo(tmp_path)
    assert [c.nom for c in repo.lister()] == ["Ajaccio", "Bastia", "Penta-di-Casinca", "Évisa"]
    assert [c.nom for c in repo.lister(population_min=5000)] == ["Ajaccio", "Bastia"]
    assert [c.code_insee for c in repo.lister(departement="2b")] == ["2B033", "2B207"]


def test_recherche(tmp_path) -> None:
    repo = _repo(tmp_path)
    assert [c.nom for c in repo.rechercher("evisa")] == ["Évisa"]
    assert [c.nom for c in repo.rechercher("penta di")] == ["Penta-di-Casinca"]
    assert [c.nom for c in repo.rechercher("a")][:2] == ["Ajaccio", "Bastia"]  # début de nom avant contenu
    assert [c.nom for c in repo.rechercher("20200")] == ["Bastia"]  # code postal
    assert repo.rechercher("100%") == []  # caractères spéciaux de LIKE neutralisés
    assert repo.rechercher("  ") == []


def test_client_n_envoie_que_les_departements() -> None:
    appels: list[httpx.Request] = []

    def repondre(requete: httpx.Request) -> httpx.Response:
        appels.append(requete)
        dep = requete.url.path.split("/")[2]
        return httpx.Response(200, json=[e for e in BRUT if e.get("codeDepartement") == dep])

    client = ClientGeoApi({"api_url": "https://geo.test", "departements": ["2A", "2B"]},
                          httpx.Client(transport=httpx.MockTransport(repondre)))
    assert len(client.brut()) == len(BRUT)
    assert [r.url.path for r in appels] == ["/departements/2A/communes", "/departements/2B/communes"]
    assert all(set(r.url.params) == {"fields", "format"} for r in appels)


def test_api_communes(client, tmp_path) -> None:
    rep = client.get("/communes")
    assert rep.status_code == 503 and rep.json()["error"]["code"] == "COMMUNES_ABSENTES"

    base = client.app.state.cfg["paths"]["database"]
    with sqlite3.connect(base) as cx:
        appliquer_migrations(cx)
        enregistrer(cx, convertir(BRUT)[0])

    geo = client.get("/communes", params={"population_min": 1000}).json()
    assert geo["type"] == "FeatureCollection"
    premiere = geo["features"][0]
    assert premiere["geometry"]["coordinates"] == [8.7391, 41.9194]
    assert premiere["properties"]["kind"] == "commune" and premiere["properties"]["nom"] == "Ajaccio"
    assert client.get("/communes/recherche", params={"q": "bast"}).json()[0]["code_insee"] == "2B033"
    assert client.get("/communes/2a004").json()["nom"] == "Ajaccio"
    assert client.get("/communes/2A000").status_code == 404
    assert client.get("/communes", params={"departement": "75"}).status_code == 422
