"""État des lignes à une date : indisponibilités de la série, avec ou sans événement (H4)."""

from datetime import datetime

from backend.core.models import Element
from backend.core.state import etat_reseau

DATE = datetime(2025, 3, 4, 10)
MAPPING = {1: "disponible", 0: "indisponible"}
# S-C est couverte par un événement du planning ; B-D est à 0 sans événement (cas de l'historique).
VALEURS = {"S-C": 0, "B-D": 0}


def etats(reseau, **options):
    etat, indisponibles = etat_reseau(reseau, DATE, "histo", VALEURS, {"S-C"}, {}, MAPPING, **options)
    return {lg.id: (lg.etat, lg.origine) for lg in etat.lignes}, {e.id for e in indisponibles}


def test_serie_sans_evenement_consignee(reseau):
    lignes, indisponibles = etats(reseau, sans_evenement="consigne")
    assert lignes["S-C"] == ("consigne", "evenement")
    assert lignes["B-D"] == ("consigne", "serie")
    assert lignes["A-B"] == ("disponible", "serie")
    # Consignée ou non, la ligne reste hors service pour l'analyse.
    assert indisponibles == {"S-C", "B-D"}


def test_serie_sans_evenement_fortuite(reseau):
    lignes, _ = etats(reseau, sans_evenement="indisponible")
    assert lignes["B-D"] == ("indisponible", "serie")


def test_consignation_saisie_sur_ligne_deja_a_zero(reseau):
    lignes, indisponibles = etats(reseau, sans_evenement="consigne", manuels=[Element.ligne("B-D")])
    assert lignes["B-D"][0] == "consigne" and list(indisponibles).count("B-D") == 1
