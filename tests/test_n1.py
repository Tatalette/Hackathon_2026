from backend.core.models import Element
from backend.core.n1 import analyse_n1


def test_reseau_complet(reseau):
    a = analyse_n1(reseau, [])
    assert a.postes_non_alimentes == []
    pertes = {p.element.id: p.postes_perdus for p in a.pertes_simulees}
    assert pertes["S-A_A"] == []          # double circuit : pas de perte
    assert pertes["B-D"] == ["D"]         # antenne
    assert [s.liaison for s in a.points_uniques_defaillance] == ["B-D"]


def test_consignation_cree_un_point_unique(reseau):
    a = analyse_n1(reseau, [Element.ligne("S-C")])
    pertes = {p.element.id: p.postes_perdus for p in a.pertes_simulees}
    assert pertes["A-B"] == ["B", "C", "D"]
    assert {s.liaison for s in a.points_uniques_defaillance} == {"A-B", "B-D", "B-C"}
    niveaux = {c.poste: c.niveau for c in a.chemins}
    assert niveaux["B"] == "fragile"


def test_etat_n_poste_coupe(reseau):
    a = analyse_n1(reseau, [Element.ligne("B-D")])
    assert a.postes_non_alimentes == ["D"]
