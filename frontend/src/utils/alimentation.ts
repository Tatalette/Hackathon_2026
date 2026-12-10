/**
 * Alimentation des postes, même règle que le backend :
 *  - « non alimenté » si plus aucune ligne disponible ne le relie à un poste source ;
 *  - « risque N-1 » s'il est alimenté mais que la perte d'une ligne de plus le couperait ;
 *  - « alimenté » sinon.
 * Sert au mock et au mode simulation (réseau modifié localement).
 */
import type { NetworkState, StatutPoste } from '../types/api';
import { parseLigneId } from './network';

export interface PosteAlimentation {
  id: string;
  is_source: boolean;
}

/** Postes reliés à un poste source par les lignes données. */
export function postesAlimentes(sources: Iterable<string>, lignes: readonly string[]): Set<string> {
  const voisins = new Map<string, string[]>();
  for (const id of lignes) {
    const { posteA, posteB } = parseLigneId(id);
    voisins.set(posteA, [...(voisins.get(posteA) ?? []), posteB]);
    voisins.set(posteB, [...(voisins.get(posteB) ?? []), posteA]);
  }
  const atteints = new Set(sources);
  const file = [...atteints];
  for (let poste = file.pop(); poste !== undefined; poste = file.pop()) {
    for (const v of voisins.get(poste) ?? []) {
      if (!atteints.has(v)) {
        atteints.add(v);
        file.push(v);
      }
    }
  }
  return atteints;
}

/** Statut de chaque poste selon les lignes disponibles (analyse N-1). */
export function statutsPostes(
  postes: readonly PosteAlimentation[],
  disponibles: readonly string[],
): NetworkState['postes'] {
  const sources = postes.filter((p) => p.is_source).map((p) => p.id);
  const alimentes = postesAlimentes(sources, disponibles);
  const aRisque = new Set<string>();
  for (const perdue of disponibles) {
    const apres = postesAlimentes(
      sources,
      disponibles.filter((id) => id !== perdue),
    );
    for (const p of alimentes) if (!apres.has(p)) aRisque.add(p);
  }
  return postes.map(({ id }) => {
    const statut: StatutPoste = !alimentes.has(id)
      ? 'non_alimente'
      : aRisque.has(id)
        ? 'risque_n1'
        : 'alimente';
    return { id, alimente: alimentes.has(id), statut };
  });
}
