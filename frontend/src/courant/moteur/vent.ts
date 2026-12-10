/**
 * Prévision de vent pour le moteur : même requête (et même cache TanStack Query) que la carte.
 */
import { queryClient } from '../../api/queryClient';
import { VARIABLE_RAFALES, rafalesQuery } from '../../api/queries';
import type { LigneFeature } from '../../types/api';
import { rafalesDemain } from '../../utils/rafales';
import type { DonneesVent } from './reponses';

/** `null` si la prévision est injoignable : la réponse le dit, sans inventer de chiffres. */
export async function chargerVent(lignes: LigneFeature[]): Promise<DonneesVent | null> {
  try {
    const grille = await queryClient.fetchQuery(rafalesQuery);
    return { ...rafalesDemain(grille, VARIABLE_RAFALES, lignes), modele: grille.modele };
  } catch (erreur) {
    console.warn('Prévision de vent indisponible.', erreur);
    return null;
  }
}
