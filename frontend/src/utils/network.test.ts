import { describe, expect, it } from 'vitest';
import { buildMockNetwork } from '../api/mock/data/network';
import { MOCK_REFERENCE } from '../api/mock/data/reference';
import { parseLigneId, splitNetwork } from './network';

describe('parseLigneId', () => {
  it('lit une ligne simple', () => {
    expect(parseLigneId('Poste39-Poste45')).toEqual({
      posteA: 'Poste39',
      posteB: 'Poste45',
      circuit: null,
      liaison: 'Poste39-Poste45',
    });
  });

  it('lit le suffixe de circuit', () => {
    expect(parseLigneId('Poste11-Poste21_B')).toMatchObject({ circuit: 'B', posteB: 'Poste21' });
  });

  it('donne la même liaison quel que soit le sens', () => {
    expect(parseLigneId('Poste44-Poste28').liaison).toBe('Poste28-Poste44');
  });

  it('rejette un identifiant mal formé', () => {
    expect(() => parseLigneId('Poste11')).toThrow();
  });
});

describe('splitNetwork', () => {
  it("sépare postes et lignes du mock (36 postes ; 48 lignes, 47 avec l'Excel sans la ligne non anonymisée)", () => {
    const { postes, lignes } = splitNetwork(buildMockNetwork());
    expect(postes).toHaveLength(36);
    expect(lignes).toHaveLength(MOCK_REFERENCE.fromExcel ? 47 : 48);
  });

  it('décale les circuits parallèles en sens opposés', () => {
    const { lignes } = splitNetwork(buildMockNetwork());
    const offsets = lignes
      .filter((l) => l.properties.liaison === 'Poste11-Poste21')
      .map((l) => l.properties.offset_index)
      .sort();
    expect(offsets).toEqual([-1, 1]);
  });
});
