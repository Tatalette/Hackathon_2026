import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors';
import { MOCK_REFERENCE } from './reference';
import { buildMockState, mockTimelineRange } from './state';

/** Premier épisode d'indisponibilité trouvé dans une série. */
function firstEpisode(serie: 'histo' | 'prev') {
  const entry = Object.entries(MOCK_REFERENCE[serie].indisponibilites).find(([, e]) => e.length);
  if (!entry) throw new Error(`aucune indisponibilité dans ${serie}`);
  const [id, [[debut, fin]]] = entry as [string, [[string, string]]];
  return { id, debut, fin };
}

describe('mock GET /network/state', () => {
  it('renvoie un état pour chaque ligne et chaque poste', () => {
    const state = buildMockState(mockTimelineRange().histo.debut);
    expect(state.source).toBe('histo');
    expect(state.lignes).toHaveLength(MOCK_REFERENCE.lignes.length);
    expect(state.postes).toHaveLength(MOCK_REFERENCE.postes.length);
  });

  it("marque « indisponible » une ligne de l'historique pendant son épisode, bornes incluses", () => {
    const { id, debut, fin } = firstEpisode('histo');
    for (const datetime of [debut, fin]) {
      const ligne = buildMockState(datetime).lignes.find((l) => l.id === id);
      expect(ligne).toMatchObject({ etat: 'indisponible', origine: 'serie' });
    }
  });

  it('marque « consignée » une ligne de la prévision (indisponibilité planifiée)', () => {
    const { id, debut } = firstEpisode('prev');
    const ligne = buildMockState(debut).lignes.find((l) => l.id === id);
    expect(ligne).toMatchObject({ etat: 'consigne', origine: 'evenement' });
  });

  it('refuse une date hors des périodes couvertes ou mal formée (422)', () => {
    expect(() => buildMockState('2026-06-01T00:00:00')).toThrow(ApiError);
    expect(() => buildMockState('2025-06-01')).toThrow(ApiError);
    expect(() => buildMockState(null)).toThrow(ApiError);
  });
});
