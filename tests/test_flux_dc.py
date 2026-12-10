"""Flux DC et détection des surcharges sur un réseau jouet calculé à la main.

        S ══(_A, _B)══ B ── C        S : source, C : poste en antenne
         \\            /
          ── A ───────               Réactances 1 p.u., capacités 70 MW.

Consommation 90 MW en B. Réseau complet : le couple _A/_B (réactance équivalente 0,5) porte
90 × 2 / 2,5 = 72 MW, soit 36 MW par circuit ; le chemin S-A-B (réactance 2) porte 18 MW.
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from backend.core.flux_dc import LigneElectrique, ParametresManquants, calcul_flux, lignes_electriques
from backend.core.surcharges import agreger_alertes, analyser_instant, detecter_surcharges
from backend.core.topology import Reseau

POSTES = ["A", "B", "C", "S"]
LIGNES = [LigneElectrique(i, a, b, 1.0, 70.0) for i, a, b in
          [("S-B_A", "S", "B"), ("S-B_B", "S", "B"), ("S-A", "S", "A"), ("A-B", "A", "B"), ("B-C", "B", "C")]]
TOUTES = [lg.id for lg in LIGNES]
SOURCES = {"S": 1.0}
SEUILS = {"vigilance": 0.9, "critique": 1.0}
T0 = datetime(2027, 6, 15, 8)
PAS = timedelta(hours=1)


def flux(en_service=TOUTES, charges=None, sources=SOURCES):
    return calcul_flux(POSTES, LIGNES, en_service, charges or {"B": 90.0}, sources)


def sans(*ids):
    return [x for x in TOUTES if x not in ids]


def cles(alertes):
    return {(a.type, a.ligne_concernee, a.ligne_perdue) for a in alertes}


# --- Flux DC -------------------------------------------------------------------------------

def test_repartition_selon_les_reactances() -> None:
    r = flux()
    assert r.flux_mw["S-B_A"] == pytest.approx(36.0)
    assert r.flux_mw["S-B_B"] == pytest.approx(36.0)
    assert r.flux_mw["S-A"] == pytest.approx(18.0)
    assert r.flux_mw["A-B"] == pytest.approx(18.0)
    assert r.production_mw == {"S": pytest.approx(90.0)}
    assert r.postes_non_alimentes == ()


def test_transit_signe_de_a_vers_b() -> None:
    assert flux(charges={"C": 10.0}).flux_mw["B-C"] == pytest.approx(10.0)


def test_perte_d_un_circuit_parallele_reporte_sur_le_jumeau() -> None:
    r = flux(sans("S-B_A"))
    assert r.flux_mw["S-B_A"] == 0.0
    assert r.flux_mw["S-B_B"] == pytest.approx(60.0)
    assert r.flux_mw["S-A"] == pytest.approx(30.0)


def test_ilot_sans_source_non_alimente() -> None:
    r = flux(sans("B-C"), {"B": 90.0, "C": 10.0})
    assert r.postes_non_alimentes == ("C",)
    assert r.charge_coupee_mw == pytest.approx(10.0)
    assert r.production_mw["S"] == pytest.approx(90.0)


def test_plusieurs_sources_au_prorata_et_bilan_nul() -> None:
    r = flux(sources={"S": 3.0, "A": 1.0})
    assert r.production_mw == {"S": pytest.approx(67.5), "A": pytest.approx(22.5)}
    assert r.flux_mw["S-B_A"] + r.flux_mw["S-B_B"] + r.flux_mw["A-B"] == pytest.approx(90.0)


def test_parametres_manquants(reseau: Reseau) -> None:
    with pytest.raises(ParametresManquants):
        lignes_electriques(reseau, {"S-A_A": (1.0, 50.0)})


# --- Surcharges et N-1 ---------------------------------------------------------------------

def test_niveaux_de_surcharge() -> None:
    par_ligne = {s.ligne_id: s for s in detecter_surcharges(LIGNES, flux(charges={"B": 175.0}), SEUILS)}
    assert set(par_ligne) == {"S-B_A", "S-B_B"}            # 70 MW sur 70 : 100 %
    assert par_ligne["S-B_A"].niveau == "critique"
    assert {s.niveau for s in detecter_surcharges(LIGNES, flux(charges={"B": 160.0}), SEUILS)} == {"vigilance"}


def test_reseau_complet_n1_sur() -> None:
    a = analyser_instant(POSTES, LIGNES, T0, (), {"B": 90.0}, SOURCES, SEUILS)
    assert a.surcharges_base == ()
    assert all(c.surcharges == () for c in a.contingences)  # pire cas : 60 MW sur 70


def test_consignation_cree_un_risque_n1() -> None:
    """S-B_A consignée : perdre S-B_B envoie 90 MW sur S-A-B (capacité 70), et inversement."""
    a = analyser_instant(POSTES, LIGNES, T0, {"S-B_A"}, {"B": 90.0}, SOURCES, SEUILS, avec_reference=True)
    assert a.surcharges_base == ()
    alertes = agreger_alertes([a], PAS)
    assert cles(alertes) == {("risque_n1_surcharge", "S-A", "S-B_B"), ("risque_n1_surcharge", "A-B", "S-B_B"),
                             ("risque_n1_surcharge", "S-B_B", "S-A"), ("risque_n1_surcharge", "S-B_B", "A-B")}
    alerte = next(x for x in alertes if x.ligne_concernee == "S-A")
    assert (alerte.niveau, alerte.flux_max_mw, alerte.indisponibles) == ("critique", pytest.approx(90.0), {"S-B_A"})
    assert "S-B_B" in alerte.message


def test_sans_indisponibilite_aucune_alerte() -> None:
    a = analyser_instant(POSTES, LIGNES, T0, (), {"B": 100.0, "C": 10.0}, SOURCES, SEUILS, avec_reference=True)
    assert agreger_alertes([a], PAS) == []


def test_poste_en_antenne_est_une_fragilite_permanente() -> None:
    charges = {"B": 90.0, "C": 10.0}
    filtre = analyser_instant(POSTES, LIGNES, T0, {"S-A"}, charges, SOURCES, SEUILS, avec_reference=True)
    assert not any(x.type == "risque_n1_coupure" for x in agreger_alertes([filtre], PAS))
    brut = analyser_instant(POSTES, LIGNES, T0, {"S-A"}, charges, SOURCES, SEUILS, avec_reference=False)
    coupures = [x for x in agreger_alertes([brut], PAS) if x.type == "risque_n1_coupure"]
    assert [(x.ligne_perdue, x.postes_coupes) for x in coupures] == [("B-C", ("C",))]


def test_consignation_qui_met_un_poste_en_antenne() -> None:
    a = analyser_instant(POSTES, LIGNES, T0, {"S-A"}, {"A": 5.0, "B": 60.0}, SOURCES, SEUILS, avec_reference=True)
    coupures = [x for x in agreger_alertes([a], PAS) if x.type == "risque_n1_coupure"]
    assert [(x.ligne_perdue, x.postes_coupes) for x in coupures] == [("A-B", ("A",))]
    assert coupures[0].charge_coupee_max_mw == pytest.approx(5.0)


def test_agregation_des_heures_consecutives() -> None:
    analyses = [analyser_instant(POSTES, LIGNES, T0 + k * PAS, {"S-B_A"}, {"B": 90.0}, SOURCES, SEUILS,
                                 avec_reference=True) for k in (0, 1, 2, 5)]
    alertes = [x for x in agreger_alertes(analyses, PAS) if x.ligne_concernee == "S-A"]
    assert [(x.debut, x.fin) for x in alertes] == [(T0, T0 + 2 * PAS), (T0 + 5 * PAS, T0 + 5 * PAS)]
