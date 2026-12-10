import { ApiError } from '../../errors';
import type { LigneState, NetworkState, SourceSerie, StatutPoste } from '../../../types/api';
import { parseLigneId } from '../../../utils/network';
import { MOCK_REFERENCE, type MockSerie } from './reference';

const ISO_HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00$/;

/**
 * Réponse de `GET /network/state?datetime=`.
 *
 * Reproduit les règles du backend : la série est déduite de la date (H14), une heure à 0 est
 * « consignée » si un événement planifié la couvre (toutes celles de la prévision) et
 * « indisponible » sinon (l'historique n'a pas d'événements) (H4).
 * Alimentation des postes comme le backend : « non alimenté » si plus aucune ligne disponible
 * ne le relie à un poste source, « risque N-1 » si la perte d'une ligne de plus le couperait.
 */
export function buildMockState(datetime: string | null): NetworkState {
  if (!datetime || !ISO_HOUR.test(datetime)) {
    throw new ApiError(422, 'DATE_INVALIDE', `Date-heure invalide : ${datetime ?? '(absente)'}.`);
  }
  const source = serieFor(datetime);
  const serie: MockSerie = MOCK_REFERENCE[source];

  const lignes: LigneState[] = MOCK_REFERENCE.lignes.map((id) => {
    // Comparaison de chaînes : valable car toutes les dates ont le même format ISO.
    const off = (serie.indisponibilites[id] ?? []).some(([d, f]) => datetime >= d && datetime <= f);
    return {
      id,
      etat: off ? (source === 'prev' ? 'consigne' : 'indisponible') : 'disponible',
      origine: off && source === 'prev' ? 'evenement' : 'serie',
      transit_mw: null,
      contraintes: [],
    };
  });

  return {
    datetime,
    source,
    lignes,
    postes: statutsPostes(lignes.filter((l) => l.etat === 'disponible').map((l) => l.id)),
  };
}

/** Postes reliés à un poste source par les lignes données. */
function postesAlimentes(lignes: readonly string[]): Set<string> {
  const voisins = new Map<string, string[]>();
  for (const id of lignes) {
    const { posteA, posteB } = parseLigneId(id);
    voisins.set(posteA, [...(voisins.get(posteA) ?? []), posteB]);
    voisins.set(posteB, [...(voisins.get(posteB) ?? []), posteA]);
  }
  const atteints = new Set(MOCK_REFERENCE.postes.filter((p) => p.is_source).map((p) => p.id));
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

/** Statut de chaque poste selon les lignes disponibles (règle du backend, analyse N-1). */
export function statutsPostes(disponibles: readonly string[]): NetworkState['postes'] {
  const alimentes = postesAlimentes(disponibles);
  const aRisque = new Set<string>();
  for (const perdue of disponibles) {
    const apres = postesAlimentes(disponibles.filter((id) => id !== perdue));
    for (const p of alimentes) if (!apres.has(p)) aRisque.add(p);
  }
  return MOCK_REFERENCE.postes.map(({ id }) => {
    const statut: StatutPoste = !alimentes.has(id)
      ? 'non_alimente'
      : aRisque.has(id)
        ? 'risque_n1'
        : 'alimente';
    return { id, alimente: alimentes.has(id), statut };
  });
}

function serieFor(datetime: string): SourceSerie {
  for (const source of ['histo', 'prev'] as const) {
    const { debut, fin } = MOCK_REFERENCE[source];
    if (datetime >= debut && datetime <= fin) return source;
  }
  const { histo, prev } = MOCK_REFERENCE;
  throw new ApiError(
    422,
    'DATE_HORS_PERIODE',
    `Aucune donnée le ${datetime} : historique du ${histo.debut} au ${histo.fin}, prévision du ${prev.debut} au ${prev.fin}.`,
  );
}

export function mockTimelineRange() {
  const span = ({ debut, fin, pas }: MockSerie) => ({ debut, fin, pas });
  return { histo: span(MOCK_REFERENCE.histo), prev: span(MOCK_REFERENCE.prev) };
}
