"""Impact des vents violents et des orages : courbes de fragilité, exposition d'un ouvrage, service et API.

Base HTB jouet (conftest) : S (42.0, 9.0), A (42.1, 9.1), B (42.0, 9.2), C (41.9, 9.1), D (41.9, 9.3).
Base HTA jouet (test_hta) : postes HTB P1 (42.00, 9.00) et P2 (42.08, 9.05), six communes autour.
"""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import numpy as np
import pytest

from backend.app.services.hta import ServiceHTA
from backend.app.services.impact_meteo import ServiceImpactMeteo
from backend.app.services.meteo import ServiceMeteo
from backend.app.services.surcharges import ServiceSurcharges
from backend.core.meteo import masque_orage, points_ligne
from backend.core.meteo_risque import Fragilite, exposer
from backend.data.bt_repository import BTRepository
from backend.data.db import connecter

from .test_alertes import cfg, service  # noqa: F401  (fixtures partagées : base jouet)
from .test_hta import base_hta  # noqa: F401
from .test_meteo import LATS, LONS, SEUILS, T0, ClientFixe, autour, cfg_meteo, grille  # noqa: F401

HTA = Fragilite(105, 10, 0.05, 0.01)


def test_courbe_de_vent() -> None:
    p = HTA.p_vent(np.array([40.0, 105.0, 180.0]))
    assert p[0] < 1e-4                                  # brise : négligeable
    assert p[1] == pytest.approx(0.025)                 # r50 : moitié du maximum
    assert p[2] == pytest.approx(0.05, rel=1e-3)        # tempête : plafond
    assert np.all(np.diff(HTA.p_vent(np.arange(0, 200, 5))) > 0)


def test_foudre_et_grele_s_ajoutent_au_vent() -> None:
    calme, orage, grele = (HTA.taux_km(np.array([20.0]), np.array([o]), np.array([g]))[0]
                           for o, g in ((False, False), (True, False), (True, True)))
    assert calme < orage < grele
    assert orage - calme == pytest.approx(-np.log(1 - 0.01))
    assert grele - calme == pytest.approx(-np.log(1 - 0.02))


def test_exposition_d_une_ligne_longueur_et_cumul() -> None:
    """Rafales de 130 km/h sur toute la zone pendant 3 h : plus la ligne est longue, plus elle risque."""
    g = grille(np.full((3, len(LATS), len(LONS)), 130.0))
    orage, gr = masque_orage(g, SEUILS)
    a, b = (41.9, 9.0), (41.9, 9.3)
    courte = exposer(g, orage, gr, points_ligne(a, (41.9, 9.05), 2.0), 4.0, HTA)
    longue = exposer(g, orage, gr, points_ligne(a, b, 2.0), 25.0, HTA)
    assert 0 < courte.probabilite[0] < longue.probabilite[0] < 1
    assert longue.probabilite_cumulee() == pytest.approx(1 - (1 - longue.probabilite[0]) ** 3)
    assert longue.phenomene(0, 70) == "vent_violent" and not longue.orage.any()


def test_seul_le_point_sous_l_orage_compte() -> None:
    """Orage (code 95) sur une seule maille : la ligne qui la traverse est « orage », pas celle d'à côté."""
    codes = np.zeros((1, len(LATS), len(LONS)))
    i, j = int(np.argmin(abs(LATS - 42.0))), int(np.argmin(abs(LONS - 9.2)))
    codes[0, i, j] = 95
    g = grille(np.full((1, len(LATS), len(LONS)), 30.0), codes)
    orage, gr = masque_orage(g, SEUILS)
    traverse = exposer(g, orage, gr, points_ligne((42.0, 9.1), (42.0, 9.3), 2.0), 16.0, HTA)
    loin = exposer(g, orage, gr, points_ligne((41.8, 8.9), (41.8, 9.0), 2.0), 8.0, HTA)
    assert traverse.phenomene(0, 70) == "orage" and loin.phenomene(0, 70) is None
    assert traverse.probabilite[0] > 0.01 > loin.probabilite[0]


# --- Service et API -------------------------------------------------------------------------

@pytest.fixture
def impact(service: ServiceSurcharges, cfg_meteo: dict, base_hta: str) -> ServiceImpactMeteo:  # noqa: F811
    """Vent violent (130 km/h) autour de D à T0, calme à T0 + 1 h."""
    rafales = np.concatenate([autour(41.9, 9.3, 130), np.full((1, len(LATS), len(LONS)), 20.0)])
    meteo = ServiceMeteo(service, cfg_meteo, ClientFixe(grille(rafales)), horloge=lambda: T0)
    hta = ServiceHTA(BTRepository(lambda: connecter(Path(base_hta), lecture_seule=True)), cfg_meteo)
    return ServiceImpactMeteo(meteo, hta, cfg_meteo)


def test_instantane_htb(impact: ServiceImpactMeteo) -> None:
    rep = impact.instantane("prevision", reseau="htb")
    par_id = {o["id"]: o for o in rep["ouvrages"]}
    assert {"D", "B-D"} <= set(par_id) and "S-A_A" not in par_id
    bd = par_id["B-D"]
    assert bd["phenomene"] == "vent_violent" and bd["rafale_kmh"] >= 100
    assert bd["consequences"]["postes_htb_coupes"] == ["D"] and bd["consequences"]["charge_coupee_mw"] == 20.0
    assert 0 < bd["probabilite_heure"] <= bd["probabilite_episode"] < 1
    assert rep["totaux"]["ouvrages_exposes"] == len(rep["ouvrages"])

    # Une heure plus tard, le vent est tombé : plus rien d'exposé.
    calme = impact.instantane("prevision", T0 + timedelta(hours=1), reseau="htb")
    assert calme["ouvrages"] == [] and calme["totaux"]["clients_sans_courant_attendus"] == 0


def test_instantane_hta_classe_par_risque(impact: ServiceImpactMeteo) -> None:
    """Tempête partout : les tronçons HTA aériens sont exposés, triés par probabilité × clients."""
    rafales = np.full((1, len(LATS), len(LONS)), 140.0)
    impact.meteo.client = ClientFixe(grille(rafales))
    rep = impact.instantane("prevision", reseau="hta")
    assert rep["ouvrages"] and all(o["reseau"] == "hta" for o in rep["ouvrages"])
    risques = [o["risque_clients"] for o in rep["ouvrages"]]
    assert risques == sorted(risques, reverse=True)
    souterrains = {t for t, g in impact.hta.repo.geometrie().items() if not g["aerien"]}
    assert not souterrains & {o["id"] for o in rep["ouvrages"]}
    for o in rep["ouvrages"]:
        c = o["consequences"]
        assert c["clients_realimentes"] + c["clients_sans_courant"] == c["clients_coupes"]
        assert o["risque_clients"] == pytest.approx(o["probabilite_heure"] * c["clients_sans_courant"], abs=0.1)


def test_chronologie_et_erreurs(impact: ServiceImpactMeteo) -> None:
    heures = impact.chronologie("prevision")["heures"]
    assert [h["instant"] for h in heures] == [T0.isoformat(), (T0 + timedelta(hours=1)).isoformat()]
    assert heures[0]["ouvrages_exposes"] > 0 and heures[1]["ouvrages_exposes"] == 0
    assert heures[0]["par_phenomene"]["vent_violent"] > 0

    from backend.app.errors import ErreurApi
    with pytest.raises(ErreurApi, match="Aucune donnée météo"):
        impact.instantane("prevision", dans_h=48)
    with pytest.raises(ErreurApi, match="réseau inconnu"):
        impact.instantane("prevision", reseau="bt")


def test_api_impact(cfg_meteo: dict) -> None:  # noqa: F811
    from fastapi.testclient import TestClient

    from backend.app.main import creer_app

    client = TestClient(creer_app(cfg_meteo))
    chrono = client.get("/meteo/impact/chronologie", params={"source": "scenario"})
    assert chrono.status_code == 200 and chrono.json()["heures"]
    debut = chrono.json()["heures"][0]["instant"]
    rep = client.get("/meteo/impact", params={"source": "scenario", "datetime": debut})
    assert rep.status_code == 200 and rep.json()["instant"] == debut and "cellules" in rep.json()
    hors = client.get("/meteo/impact", params={"source": "scenario", "datetime": "2000-01-01T00:00"})
    assert hors.status_code == 422 and hors.json()["error"]["code"] == "INSTANT_HORS_PREVISION"
