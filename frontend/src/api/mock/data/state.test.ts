import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors';
import { MOCK_REFERENCE } from './reference';
import { parseLigneId } from '../../../utils/network';
import { buildMockState, mockTimelineRange, statutsPostes } from './state';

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

describe('mock : alimentation des postes (règle du backend)', () => {
  const lignes = MOCK_REFERENCE.lignes;
  const sources = MOCK_REFERENCE.postes.filter((p) => p.is_source).map((p) => p.id);
  const statutDe = (postes: ReturnType<typeof statutsPostes>, id: string) =>
    postes.find((p) => p.id === id)?.statut;

  it('alimente tous les postes quand toutes les lignes sont disponibles', () => {
    const postes = statutsPostes(lignes);
    expect(postes.some((p) => p.statut === 'non_alimente')).toBe(false);
    for (const s of sources) expect(statutDe(postes, s)).toBe('alimente');
  });

  it("coupe un poste dont toutes les lignes sont indisponibles, et l'annonce non alimenté", () => {
    const poste = MOCK_REFERENCE.postes.find((p) => !p.is_source)?.id ?? '';
    const touche = (id: string) => {
      const { posteA, posteB } = parseLigneId(id);
      return posteA === poste || posteB === poste;
    };
    const postes = statutsPostes(lignes.filter((id) => !touche(id)));
    expect(statutDe(postes, poste)).toBe('non_alimente');
    expect(postes.find((p) => p.id === poste)?.alimente).toBe(false);
  });

  it('signale à risque N-1 un poste relié par une seule ligne', () => {
    const degre = new Map<string, number>();
    for (const id of lignes) {
      const { posteA, posteB } = parseLigneId(id);
      degre.set(posteA, (degre.get(posteA) ?? 0) + 1);
      degre.set(posteB, (degre.get(posteB) ?? 0) + 1);
    }
    const antenne = [...degre].find(([id, d]) => d === 1 && !sources.includes(id))?.[0];
    if (antenne) expect(statutDe(statutsPostes(lignes), antenne)).toBe('risque_n1');
  });
});
