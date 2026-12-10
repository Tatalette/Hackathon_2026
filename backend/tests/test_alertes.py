"""Service d'alerte de surcharge sur la base jouet, envoi SMTP réel vers un serveur local, API.

Base jouet (conftest) : S-C en chantier du 05/01/2027 8 h au 07/01/2027 17 h ; B consomme 5 MW,
D 20 MW. Avec S-C ouverte, tout passe par S-A (double circuit) puis A-B :
- perdre S-A_A envoie 25 MW sur S-A_B (capacité 20) → surcharge critique, créée par le chantier
  (sur le réseau complet, la même perte ne met que 12,5 MW sur S-A_B) ;
- perdre A-B coupe B, C et D (25 MW) → coupure créée par le chantier ;
- perdre B-D coupe D même sans chantier → fragilité permanente, non remontée.
"""

from __future__ import annotations

import socket
import sqlite3
from datetime import datetime
from pathlib import Path

import pytest
from aiosmtpd.controller import Controller
from aiosmtpd.handlers import Message
from fastapi.testclient import TestClient

from backend.app.errors import ErreurApi
from backend.app.services.reseau import ServiceReseau
from backend.app.services.surcharges import ServiceSurcharges
from backend.config import charger_config
from backend.core.models import Element, TypeElement
from backend.data.importer import charger_base
from backend.data.repository import Repository

from .conftest import donnees_jouet

CHANTIER = datetime(2027, 1, 5, 8)
HORS_CHANTIER = datetime(2027, 1, 2, 8)
PARAMS = """# paramètres de test
ligne_id,reactance_pu,capacite_mw
S-A_A,1,20
S-A_B,1,20
A-B,1,30
S-C,1,30
C-B,1,30
B-D,1,30
"""


class Boite(Message):
    """Serveur SMTP de test : garde les mails reçus en mémoire."""

    def __init__(self) -> None:
        super().__init__()
        self.recus = []

    def handle_message(self, message) -> None:
        self.recus.append(message)


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def cfg(tmp_path: Path) -> dict:
    base = tmp_path / "jouet.db"
    with sqlite3.connect(base) as cx:
        charger_base(cx, donnees_jouet())
    (tmp_path / "params.csv").write_text(PARAMS)
    cfg = charger_config()
    cfg["paths"] = {**cfg["paths"], "database": str(base), "reports_dir": str(tmp_path / "rapports"),
                    "database_historique": str(tmp_path / "historique.db"),
                    "database_simulation": str(tmp_path / "simulation.db"),
                    "database_meteo": str(tmp_path / "meteo.db"),
                    "line_params": str(tmp_path / "params.csv"), "alert_state": str(tmp_path / "envoyees.json")}
    cfg["network"] = {**cfg["network"], "source_stations": ["S"]}
    cfg["flux"] = {"hourly_profile": [1.0] * 24}
    cfg["api"] = {**cfg["api"], "api_key": ""}
    cfg["mail"] = {**cfg["mail"], "smtp_host": "127.0.0.1", "smtp_port": port_libre(),
                   "recipients": ["dest@exemple.local"], "fallback_dir": str(tmp_path / "mails")}
    return cfg


@pytest.fixture
def service(cfg: dict) -> ServiceSurcharges:
    repo = Repository(sqlite3.connect(cfg["paths"]["database"], check_same_thread=False))
    repo.cx.row_factory = sqlite3.Row
    return ServiceSurcharges(ServiceReseau(repo, cfg), cfg)


@pytest.fixture
def smtp(cfg: dict):
    boite = Boite()
    ctrl = Controller(boite, hostname="127.0.0.1", port=cfg["mail"]["smtp_port"])
    ctrl.start()
    yield boite
    ctrl.stop()


def test_chantier_cree_surcharge_et_coupure(service: ServiceSurcharges) -> None:
    r = service.executer(CHANTIER, 2)
    assert r.nb_instants == 3
    assert {(a.type, a.ligne_concernee, a.ligne_perdue) for a in r.alertes} == {
        ("risque_n1_surcharge", "S-A_B", "S-A_A"),
        ("risque_n1_surcharge", "S-A_A", "S-A_B"),
        ("risque_n1_coupure", None, "A-B"),
    }
    surcharge = next(a for a in r.alertes if a.ligne_concernee == "S-A_B")
    assert surcharge.flux_max_mw == pytest.approx(25.0) and surcharge.niveau == "critique"
    assert surcharge.indisponibles == {"S-C"}
    assert (surcharge.debut, surcharge.fin) == (CHANTIER, CHANTIER.replace(hour=10))
    coupure = next(a for a in r.alertes if a.type == "risque_n1_coupure")
    assert coupure.postes_coupes == ("B", "C", "D") and coupure.charge_coupee_max_mw == pytest.approx(25.0)


def test_sans_chantier_aucune_alerte(service: ServiceSurcharges) -> None:
    assert service.executer(HORS_CHANTIER, 2).alertes == []


def test_consignation_simulee(service: ServiceSurcharges) -> None:
    """Hors chantier, consigner S-C reproduit les mêmes risques."""
    r = service.executer(HORS_CHANTIER, 0, [Element.ligne("S-C")])
    assert len(r.alertes) == 3


def test_disjoncteur_transfo_supprime_la_consommation(service: ServiceSurcharges) -> None:
    """Transformateur de D consigné : il ne reste que 5 MW en B, plus aucune surcharge."""
    r = service.executer(CHANTIER, 0, [Element(TypeElement.DISJONCTEUR_TRANSFO, "D")])
    assert {a.type for a in r.alertes} == {"risque_n1_coupure"}
    assert r.alertes[0].charge_coupee_max_mw == pytest.approx(5.0)


def test_erreurs(service: ServiceSurcharges) -> None:
    with pytest.raises(ErreurApi, match="Aucune donnée"):
        service.executer(datetime(2024, 1, 1), 1)
    with pytest.raises(ErreurApi) as exc:
        service.executer(CHANTIER, 1, [Element.ligne("X-Y")])
    assert exc.value.code == "ELEMENT_INCONNU"


def test_mail_envoye_puis_pas_de_doublon(service: ServiceSurcharges, smtp: Boite) -> None:
    r = service.executer(CHANTIER, 2, envoyer_mail=True)
    assert r.envoi.mode == "smtp" and len(smtp.recus) == 1
    mail = smtp.recus[0]
    assert "3 alerte(s) dont 3 critique(s)" in mail["Subject"] and mail["To"] == "dest@exemple.local"
    assert "S-A_B" in mail.get_payload()[0].get_payload(decode=True).decode()

    r2 = service.executer(CHANTIER, 2, envoyer_mail=True)
    assert r2.nouvelles == [] and r2.envoi is None and len(smtp.recus) == 1
    r3 = service.executer(CHANTIER, 2, envoyer_mail=True, forcer=True)
    assert r3.envoi.mode == "smtp" and len(smtp.recus) == 2


def test_serveur_injoignable_ecrit_un_fichier(service: ServiceSurcharges, cfg: dict) -> None:
    r = service.executer(CHANTIER, 0, envoyer_mail=True)  # aucun serveur n'écoute sur ce port
    assert r.envoi.mode == "fichier"
    assert len(list(Path(cfg["mail"]["fallback_dir"]).glob("*.eml"))) == 1


def test_api_alertes(cfg: dict) -> None:
    from backend.app.main import creer_app

    client = TestClient(creer_app(cfg))
    rep = client.post("/alertes/run", json={"datetime": CHANTIER.isoformat(), "horizon_h": 2})
    assert rep.status_code == 200
    corps = rep.json()
    assert (corps["nb_instants"], corps["nb_critiques"], corps["mail"]) == (3, 3, None)
    alerte = next(a for a in corps["alertes"] if a["ligne_concernee"] == "S-A_B")
    assert alerte["transit_max_mw"] == 25.0 and alerte["taux_charge_max"] == 1.25
    assert alerte["lignes_indisponibles"] == ["S-C"] and alerte["nouvelle"] is True

    rep = client.post("/alertes/run", json={"datetime": CHANTIER.isoformat(),
                                            "consignations": [{"type": "ligne", "id": "X-Y"}]})
    assert rep.status_code == 404 and rep.json()["error"]["code"] == "ELEMENT_INCONNU"
    rep = client.post("/alertes/run", json={"datetime": CHANTIER.isoformat(), "horizon_h": -1})
    assert rep.status_code == 422
