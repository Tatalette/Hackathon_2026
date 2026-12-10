from datetime import datetime

from backend.core.models import StatutSecours

HIVER, ETE = datetime(2027, 1, 15, 12), datetime(2027, 7, 15, 12)


def test_partiel_en_hiver(secours):
    s = secours.evaluer("D", HIVER)
    assert s.secours is StatutSecours.PARTIEL and s.deficit_mw == 5.0


def test_total_en_ete(secours):
    assert secours.evaluer("D", ETE).secours is StatutSecours.TOTAL


def test_nul_et_inconnu(secours):
    assert secours.evaluer("B", HIVER).secours is StatutSecours.NUL
    assert secours.evaluer("A", HIVER).secours is StatutSecours.INCONNU
