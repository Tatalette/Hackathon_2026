"""État du réseau à une date : interprétation des séries de disponibilité (H4) et des consignations fictives."""

from __future__ import annotations

from datetime import datetime

from .models import Element, EtatLigne, EtatReseau, TypeElement
from .topology import Reseau


def etat_reseau(
    reseau: Reseau,
    date: datetime,
    source: str,
    valeurs: dict[str, int],
    lignes_en_evenement: set[str],
    transits: dict[str, float],
    mapping: dict[int, str],
    fictifs: list[Element] = (),
    manuels: list[Element] = (),
) -> tuple[EtatReseau, list[Element]]:
    """Renvoie l'état de chaque ligne et la liste des éléments indisponibles à analyser.

    * valeur « indisponible » couverte par un événement -> ``consigne`` (origine ``evenement``) ;
    * valeur « indisponible » sans événement -> ``indisponible`` (origine ``serie``) ;
    * consignation enregistrée dans la table consignation_manuelle -> ``consigne`` (origine ``manuel``) ;
    * consignation simulée par l'utilisateur dans l'interface -> ``fictif``.
    """
    lignes_fictives = reseau.lignes_hors_service(fictifs)
    lignes_manuelles = reseau.lignes_hors_service(manuels)
    etats, indisponibles = [], []
    for ligne_id in reseau.lignes:
        etat = mapping.get(int(valeurs.get(ligne_id, 1)), "disponible")
        if etat != "disponible":
            if ligne_id in lignes_en_evenement:
                etat_ligne = EtatLigne(ligne_id, "consigne", "evenement")
            else:
                etat_ligne = EtatLigne(ligne_id, etat, "serie")
            indisponibles.append(Element(TypeElement.LIGNE, ligne_id))
        elif ligne_id in lignes_manuelles:
            etat_ligne = EtatLigne(ligne_id, "consigne", "manuel")
        elif ligne_id in lignes_fictives:
            etat_ligne = EtatLigne(ligne_id, "fictif", "fictif")
        else:
            etat_ligne = EtatLigne(ligne_id, "disponible", "serie")
        etat_ligne.transit_mw = transits.get(ligne_id)
        etats.append(etat_ligne)
    for e in [*manuels, *fictifs]:  # sans doublon (un id de ligne et un id de poste ne se confondent pas)
        if all(i.id != e.id for i in indisponibles):
            indisponibles.append(e)
    return EtatReseau(date, source, etats), indisponibles
