import { ApiError } from '../../errors';
import type { LigneState, NetworkState, SourceSerie } from '../../../types/api';
import { MOCK_REFERENCE, type MockSerie } from './reference';

const ISO_HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00$/;

/**
 * Réponse de `GET /network/state?datetime=`.
 *
 * Reproduit les règles du backend : la série est déduite de la date (H14), une heure à 0 est
 * « consignée » si un événement planifié la couvre (toutes celles de la prévision) et
 * « indisponible » sinon (l'historique n'a pas d'événements) (H4).
 * Le mock ne calcule pas l'alimentation des postes : ils sont tous déclarés alimentés.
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
    postes: MOCK_REFERENCE.postes.map((p) => ({ id: p.id, alimente: true, statut: 'alimente' })),
  };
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
