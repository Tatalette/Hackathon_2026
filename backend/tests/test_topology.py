from backend.core.models import Element, TypeElement
from backend.core.topology import parser_ligne, renommer_ligne


def test_parser_ligne_suffixe():
    lg = parser_ligne("Poste21-Poste11_A")
    assert (lg.poste_a, lg.poste_b, lg.circuit, lg.liaison) == ("Poste21", "Poste11", "A", "Poste11-Poste21")


def test_alias_applique():
    assert renommer_ligne("NomReel-Poste34", {"NomReel": "Poste99"}) == "Poste99-Poste34"


def test_double_circuit_reste_connexe(reseau):
    assert reseau.postes_alimentes({"S-A_A"}) == set("SABCD")


def test_jeu_de_barres_ouvre_toutes_les_lignes_du_poste(reseau):
    hs = reseau.lignes_hors_service([Element(TypeElement.JEU_DE_BARRES, "B")])
    assert hs == {"A-B", "C-B", "B-D"}


def test_chemins_disjoints(reseau):
    chemins = reseau.chemins_disjoints()
    assert chemins["A"] == 3  # 2 circuits directs + passage par C-B-A
    assert chemins["D"] == 1  # antenne
