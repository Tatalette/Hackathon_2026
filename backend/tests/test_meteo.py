"""Météo : géométrie, interpolation, exposition, suivi des cellules, client Open-Meteo, service et API.

Les grilles sont fabriquées à la main pour que les résultats se vérifient de tête. La base jouet
(conftest) place S (42.0, 9.0), A (42.1, 9.1), B (42.0, 9.2), C (41.9, 9.1), D (41.9, 9.3).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.app.services.meteo import ServiceMeteo
from backend.app.services.surcharges import ServiceSurcharges
from backend.core.meteo import (
    VARIABLES,
    GrilleMeteo,
    SeuilsMeteo,
    cap_deg,
    distance_km,
    expositions,
    grille_reguliere,
    points_ligne,
    suivre_cellules,
    valeurs_au_point,
)
from backend.core.meteo_scenario import ScenarioOrage
from backend.data.meteo_open_meteo import ClientOpenMeteo, Limiteur, MeteoIndisponible, tranches

from .test_alertes import cfg, service  # noqa: F401  (fixtures partagées : base jouet)

T0 = datetime(2027, 1, 2, 8)
SEUILS = SeuilsMeteo()
LATS, LONS = grille_reguliere(41.8, 42.2, 8.9, 9.4, 0.1)   # 5 × 6 mailles autour de la base jouet


def grille(rafales: np.ndarray, codes: np.ndarray | None = None) -> GrilleMeteo:
    """Grille à partir d'un tableau de rafales (instants, lats, lons) ; autres champs neutres."""
    zeros = np.zeros_like(rafales, dtype=float)
    champs = {v: zeros.copy() for v in VARIABLES}
    champs["wind_gusts_10m"] = rafales.astype(float)
    champs["weather_code"] = zeros if codes is None else codes.astype(float)
    instants = tuple(T0 + timedelta(hours=k) for k in range(rafales.shape[0]))
    return GrilleMeteo(instants, LATS, LONS, champs, "test", "test")


def autour(lat: float, lon: float, valeur: float, fond: float = 20.0, n: int = 1) -> np.ndarray:
    """Rafales ``valeur`` sur la maille la plus proche de (lat, lon), ``fond`` ailleurs."""
    r = np.full((n, len(LATS), len(LONS)), fond)
    r[:, int(np.argmin(abs(LATS - lat))), int(np.argmin(abs(LONS - lon)))] = valeur
    return r


# --- Géométrie et interpolation -----------------------------------------------------------

def test_distance_et_cap() -> None:
    assert distance_km((42.0, 9.0), (43.0, 9.0)) == pytest.approx(111.2, abs=0.2)
    assert cap_deg((42.0, 9.0), (43.0, 9.0)) == pytest.approx(0.0)
    assert cap_deg((42.0, 9.0), (42.0, 9.5)) == pytest.approx(90.0, abs=0.5)


def test_points_le_long_d_une_ligne() -> None:
    pts = points_ligne((42.0, 9.0), (42.0, 9.2), pas_km=2.0)   # 16,5 km → 9 tronçons
    assert pts[0] == (42.0, 9.0) and pts[-1] == (42.0, 9.2) and len(pts) == 10


def test_interpolation_bilineaire() -> None:
    r = np.zeros((1, len(LATS), len(LONS)))
    r[0] = np.add.outer(LATS * 100, LONS * 10)                  # champ linéaire : interpolation exacte
    assert valeurs_au_point(grille(r), r, (42.05, 9.15))[0] == pytest.approx(4205 + 91.5)


# --- Exposition -----------------------------------------------------------------------------

def test_vent_violent_sur_un_poste_et_au_pire_point_d_une_ligne() -> None:
    g = grille(autour(41.9, 9.3, 110))                          # rafales sur D uniquement
    expo = expositions(g, SEUILS, {"D": (41.9, 9.3), "S": (42.0, 9.0)},
                       {"B-D": ((42.0, 9.2), (41.9, 9.3)), "S-A": ((42.0, 9.0), (42.1, 9.1))})
    assert {(e.element_type, e.element_id, e.phenomene, e.niveau) for e in expo} == {
        ("poste", "D", "vent_violent", "critique"), ("ligne", "B-D", "vent_violent", "critique")}
    ligne = next(e for e in expo if e.element_id == "B-D")
    assert ligne.rafale_max_kmh == pytest.approx(110) and ligne.point_max == pytest.approx((41.9, 9.3))


def test_seuil_de_vigilance() -> None:
    expo = expositions(grille(autour(41.9, 9.3, 80)), SEUILS, {"D": (41.9, 9.3)}, {})
    assert [(e.phenomene, e.niveau) for e in expo] == [("vent_violent", "vigilance")]


def test_orage_remplace_le_vent_et_grele_critique() -> None:
    codes = np.zeros((2, len(LATS), len(LONS)))
    codes[0, 1, 4] = 95                                         # maille (41.9, 9.3) : orage
    codes[1, 1, 4] = 99                                         # puis orage avec grêle
    expo = expositions(grille(autour(41.9, 9.3, 90, n=2), codes), SEUILS, {"D": (41.9, 9.3)}, {})
    attendu = [("orage", "critique", T0, T0 + timedelta(hours=1))]
    assert [(e.phenomene, e.niveau, e.debut, e.fin) for e in expo] == attendu


def test_heures_consecutives_regroupees() -> None:
    r = np.concatenate([autour(41.9, 9.3, 110), autour(41.9, 9.3, 20), autour(41.9, 9.3, 110, n=2)])
    expo = expositions(grille(r), SEUILS, {"D": (41.9, 9.3)}, {})
    h = timedelta(hours=1)
    assert [(e.debut, e.fin) for e in expo] == [(T0, T0), (T0 + 2 * h, T0 + 3 * h)]


# --- Scénario et suivi des cellules ---------------------------------------------------------

def test_scenario_suivi_vitesse_et_cap() -> None:
    sc = ScenarioOrage(depart=T0, duree_h=10, lat_depart=41.5, lon_depart=8.6, cap_deg=45, vitesse_kmh=30,
                       rayon_km=10)
    lats, lons = grille_reguliere(41.3, 43.1, 8.4, 9.7, 0.05)
    g = sc.generer(lats, lons)
    assert g.instants[0] == T0 and len(g.instants) == 11
    trajectoires = [t for t in suivre_cellules(g, SEUILS) if t.phenomene == "orage"]
    assert len(trajectoires) == 1
    vitesse, cap = trajectoires[0].vitesse_et_cap()
    assert vitesse == pytest.approx(30, rel=0.15) and cap == pytest.approx(45, abs=8)
    assert np.array_equal(sc.generer(lats, lons).champs["cape"], g.champs["cape"])   # reproductible


# --- Client Open-Meteo ----------------------------------------------------------------------

def _reponse_open_meteo(requete: httpx.Request) -> httpx.Response:
    lats = requete.url.params["latitude"].split(",")
    jour = requete.url.params["start_date"]
    corps = [{"hourly": {"time": [f"{jour}T00:00", f"{jour}T01:00"],
                         **{v: [float(k), float(k) + 0.5] for v in VARIABLES}}} for k in range(len(lats))]
    return httpx.Response(200, json=corps)


def _cfg_client() -> dict:
    return {"api_url": "https://meteo.test/v1/forecast", "models": "best_match", "timezone": "Europe/Paris"}


def test_client_ordre_des_points_periode_et_confidentialite() -> None:
    appels = []

    def transport(req: httpx.Request) -> httpx.Response:
        appels.append(req)
        return _reponse_open_meteo(req)

    client = ClientOpenMeteo(_cfg_client(), httpx.Client(transport=httpx.MockTransport(transport)))
    lats, lons = np.array([41.9, 42.0]), np.array([9.0, 9.1, 9.2])
    g = client.periode(lats, lons, date(2026, 12, 9), date(2026, 12, 15))
    assert g.champs["wind_gusts_10m"].shape == (2, 2, 3)
    assert g.champs["wind_gusts_10m"][1, 1, 2] == 5.5        # 6e point (42.0, 9.2), 2e heure
    # Seuls les points de grille partent vers le service externe.
    assert appels[0].url.params["latitude"] == "41.9000,41.9000,41.9000,42.0000,42.0000,42.0000"
    assert (appels[0].url.params["start_date"], appels[0].url.params["end_date"]) == ("2026-12-09", "2026-12-15")
    with pytest.raises(ValueError):
        client.periode(lats, lons, date(2026, 12, 1), date(2026, 12, 15))   # plus de 14 jours


def test_client_injoignable() -> None:
    def panne(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("hors ligne", request=req)

    en_panne = ClientOpenMeteo(_cfg_client(), httpx.Client(transport=httpx.MockTransport(panne)))
    with pytest.raises(MeteoIndisponible):
        en_panne.periode(np.array([42.0]), np.array([9.0]), date(2026, 12, 10), date(2026, 12, 10))


def test_limiteur_et_tranches() -> None:
    t = [0.0]
    attentes = []

    def dormir(s: float) -> None:
        attentes.append(s)
        t[0] += s

    lim = Limiteur(500, horloge=lambda: t[0], dormir=dormir)
    lim.attendre(300)
    lim.attendre(200)
    assert attentes == []
    lim.attendre(100)                           # 600 > 500 sur la minute : attente
    assert attentes and t[0] >= 60
    assert tranches(date(2026, 9, 9), date(2026, 10, 6)) == [
        (date(2026, 9, 23), date(2026, 10, 6)), (date(2026, 9, 9), date(2026, 9, 22))]


# --- Service et API sur la base jouet -------------------------------------------------------

class ClientFixe:
    """Remplace Open-Meteo : renvoie toujours la même grille, quelle que soit la période."""

    modele = "test"

    def __init__(self, g: GrilleMeteo):
        self.g = g
        self.periodes: list[tuple[date, date]] = []

    def periode(self, lats, lons, debut: date, fin: date) -> GrilleMeteo:
        self.periodes.append((debut, fin))
        return self.g


@pytest.fixture
def cfg_meteo(cfg: dict, tmp_path: Path) -> dict:  # noqa: F811
    cfg["meteo"] = {**cfg["meteo"], "grille": {"lat_min": 41.8, "lat_max": 42.2, "lon_min": 8.9, "lon_max": 9.4,
                                               "pas_deg": 0.1},
                    "api_url": "http://127.0.0.1:1/injoignable", "timeout_s": 1}
    return cfg


def test_service_orage_sur_d(service: ServiceSurcharges, cfg_meteo: dict) -> None:  # noqa: F811
    """Vent violent sur D : la perte de B-D coupe D (20 MW) ; celle du poste D n'affecte que lui."""
    meteo = ServiceMeteo(service, cfg_meteo, ClientFixe(grille(autour(41.9, 9.3, 110))), horloge=lambda: T0)
    rep = meteo.alertes("prevision")
    par_element = {a["element_id"]: a for a in rep["alertes"]}
    assert set(par_element) == {"D", "B-D"}
    assert par_element["B-D"]["consequences"]["postes_coupes"] == ["D"]
    assert par_element["B-D"]["consequences"]["charge_coupee_mw"] == 20.0
    assert par_element["D"]["consequences"]["gravite"] == "aucune" and par_element["D"]["conso_poste_touche_mw"] == 20.0
    assert par_element["B-D"]["dans_h"] == 0 and "en cours" in par_element["B-D"]["message"]
    assert rep["pertes_simultanees"] == []   # D et B-D ensemble ne coupent que D, déjà compté


def test_service_consignation_aggrave_l_exposition(service: ServiceSurcharges, cfg_meteo: dict) -> None:  # noqa: F811
    """S-C consignée : B et D ne tiennent plus que par A-B ; un coup de vent sur A-B les couperait."""
    meteo = ServiceMeteo(service, cfg_meteo, ClientFixe(grille(autour(42.05, 9.15, 110))), horloge=lambda: T0)
    from backend.core.models import Element
    sans = {a["element_id"]: a for a in meteo.alertes("prevision")["alertes"]}
    avec = {a["element_id"]: a for a in meteo.alertes("prevision", [Element.ligne("S-C")])["alertes"]}
    assert sans["A-B"]["consequences"]["gravite"] == "aucune"
    assert avec["A-B"]["consequences"]["postes_coupes"] == ["B", "C", "D"]


def test_api_meteo(cfg_meteo: dict) -> None:
    from backend.app.main import creer_app

    client = TestClient(creer_app(cfg_meteo))
    g = client.get("/meteo/grille?source=scenario&variables=wind_gusts_10m&pas_h=2").json()
    assert set(g["valeurs"]) == {"wind_gusts_10m"} and g["unites"] == {"wind_gusts_10m": "km/h"}
    assert len(g["valeurs"]["wind_gusts_10m"][0]) == len(g["lats"]) == 5
    assert client.get("/meteo/trajectoires?source=scenario").json()["type"] == "FeatureCollection"
    rep = client.post("/meteo/alertes", json={"source": "scenario"})
    assert rep.status_code == 200 and "alertes" in rep.json()
    assert client.get("/config/ui").json()["meteo"]["phenomenes"]["orage"]["label"] == "Orage"

    # Open-Meteo injoignable et aucun cache : erreur claire.
    rep = client.post("/meteo/alertes", json={"source": "prevision"})
    assert rep.status_code == 503 and rep.json()["error"]["code"] == "METEO_INDISPONIBLE"
    assert client.get("/meteo/grille?variables=inconnue").json()["error"]["code"] == "VARIABLE_INCONNUE"


# --- Base météo : m-3 → j+5 -----------------------------------------------------------------

class ClientPeriode:
    """Open-Meteo simulé : rafale = jour du mois, pour chaque heure des jours demandés."""

    modele = "open-meteo:test"

    def __init__(self) -> None:
        self.periodes: list[tuple[date, date]] = []
        self.en_panne = False

    def periode(self, lats, lons, debut: date, fin: date) -> GrilleMeteo:
        if self.en_panne:
            raise MeteoIndisponible("hors ligne")
        self.periodes.append((debut, fin))
        n = ((fin - debut).days + 1) * 24
        instants = tuple(datetime.combine(debut, datetime.min.time()) + timedelta(hours=k) for k in range(n))
        champs = {v: np.zeros((n, len(lats), len(lons))) for v in VARIABLES}
        champs["wind_gusts_10m"] = np.array([np.full((len(lats), len(lons)), t.day) for t in instants], dtype=float)
        return GrilleMeteo(instants, lats, lons, champs, "prevision", self.modele)


def test_base_meteo_de_m3_a_j5(service: ServiceSurcharges, cfg_meteo: dict, tmp_path: Path) -> None:  # noqa: F811
    cfg_meteo["paths"] = {**cfg_meteo["paths"], "database_meteo": str(tmp_path / "meteo.db")}
    cfg_meteo["meteo"] = {**cfg_meteo["meteo"], "jours_passes": 20, "forecast_days": 6}
    horloge = [datetime(2026, 12, 10, 14, 25)]
    client = ClientPeriode()
    meteo = ServiceMeteo(service, cfg_meteo, client, horloge=lambda: horloge[0])

    # Première demande : hier → j+5 téléchargé et enregistré
    plage = meteo.plage_dict()
    assert client.periodes == [(date(2026, 12, 9), date(2026, 12, 15))]
    assert (plage["debut"], plage["fin"]) == ("2026-12-09T00:00:00", "2026-12-15T23:00:00")
    # Historique : jours manquants par tranches de 14 jours, de la plus récente à la plus ancienne
    assert meteo.completer_historique() == 2
    assert client.periodes[1:] == [(date(2026, 11, 25), date(2026, 12, 8)), (date(2026, 11, 20), date(2026, 11, 24))]
    assert meteo.completer_historique() == 0                       # rien de plus à télécharger
    assert meteo.plage_dict()["debut"] == "2026-11-20T00:00:00"     # m-3 (ici 20 jours)

    # Une fenêtre quelconque de la période, servie depuis la base
    g = meteo.grille_dict("prevision", ["wind_gusts_10m"], debut=datetime(2026, 11, 30, 22),
                          fin=datetime(2026, 12, 1, 1))
    assert g["instants"][0] == "2026-11-30T22:00:00" and len(g["instants"]) == 4
    assert [v[0][0] for v in g["valeurs"]["wind_gusts_10m"]] == [30, 30, 1, 1]
    assert len(client.periodes) == 3                                # aucun appel : moins d'une heure
    with pytest.raises(Exception, match="8 jours"):
        meteo.grille_dict("prevision", debut=datetime(2026, 11, 20), fin=datetime(2026, 12, 15))

    # Une heure plus tard, Open-Meteo en panne : la base est servie telle quelle
    horloge[0] += timedelta(hours=1)
    client.en_panne = True
    assert meteo.grille_dict("prevision", ["wind_gusts_10m"])["instants"][0] == "2026-12-10T00:00:00"

    # Le lendemain, les jours au-delà de m-3 sont supprimés
    horloge[0] += timedelta(days=1)
    client.en_panne = False
    meteo.assurer_a_jour()
    meteo.completer_historique()
    assert meteo.plage_dict()["debut"] == "2026-11-21T00:00:00"
    assert meteo.plage_dict()["fin"] == "2026-12-16T23:00:00"
