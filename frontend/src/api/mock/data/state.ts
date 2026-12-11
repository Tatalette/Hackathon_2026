import { ApiError } from '../../errors';
import type { LigneState, NetworkState, SourceSerie } from '../../../types/api';
import { statutsPostes as statutsAlimentation } from '../../../utils/alimentation';
import { episodesSaisisMock, lignesConsigneesMock } from './consignations';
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

  const saisies = lignesConsigneesMock(datetime);
  const lignes: LigneState[] = MOCK_REFERENCE.lignes.map((id) => {
    // Une consignation saisie prime sur la série (comme côté backend).
    if (saisies.has(id)) {
      return { id, etat: 'consigne', origine: 'manuel', transit_mw: null, contraintes: [] };
    }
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

/** Statut des postes du réseau de référence selon les lignes disponibles (règle du backend). */
export function statutsPostes(disponibles: readonly string[]): NetworkState['postes'] {
  return statutsAlimentation(
    MOCK_REFERENCE.postes.map((p) => ({ id: p.id, is_source: p.is_source ?? false })),
    disponibles,
  );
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

/**
 * Réponse de `GET /timeline/consignations`. Comme pour l'état (H4), seule la prévision a des
 * événements planifiés (`jours`, consignations) ; l'historique n'a que des indisponibilités.
 */
export function mockJoursConsignes(): { jours: string[]; indisponibles: string[] } {
  const jours = joursDe(MOCK_REFERENCE.prev.indisponibilites);
  for (const j of joursDe(episodesSaisisMock())) jours.add(j);
  const indisponibles = [...joursDe(MOCK_REFERENCE.histo.indisponibilites)].filter((j) => !jours.has(j));
  return { jours: [...jours].sort(), indisponibles: indisponibles.sort() };
}

/** Jours touchés par au moins un épisode hors service (ligne → épisodes). */
function joursDe(indisponibilites: MockSerie['indisponibilites']): Set<string> {
  const jours = new Set<string>();
  for (const episodes of Object.values(indisponibilites)) {
    for (const [debut, fin] of episodes) {
      const dernier = fin.slice(0, 10);
      for (let t = Date.parse(`${debut.slice(0, 10)}T00:00:00Z`); ; t += 86_400_000) {
        const jour = new Date(t).toISOString().slice(0, 10);
        jours.add(jour);
        if (jour >= dernier) break;
      }
    }
  }
  return jours;
}
