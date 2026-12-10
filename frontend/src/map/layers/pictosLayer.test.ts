import { describe, expect, it } from 'vitest';
import type { EtatLigne, LigneFeature } from '../../types/api';
import { lignesAPictogramme, milieu, urlPicto } from './pictosLayer';

const ligne = (id: string, liaison: string): LigneFeature =>
  ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [] },
    properties: { id, liaison },
  }) as unknown as LigneFeature;

describe('pictogrammes des lignes', () => {
  it('pose le pictogramme au milieu du tracé, en longueur', () => {
    const [x, y] = milieu([
      [0, 0],
      [0, 1],
      [0, 3],
    ]);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(1.5);
    expect(milieu([[5, 6, 100]])).toEqual([5, 6, 100]);
  });

  it('garde une ligne par liaison hors service, la plus grave', () => {
    const etats: Record<string, EtatLigne> = {
      a1: 'consigne',
      a2: 'indisponible',
      b1: 'disponible',
    };
    const garde = lignesAPictogramme(
      [ligne('a1', 'A'), ligne('a2', 'A'), ligne('b1', 'B')],
      (id) => etats[id] ?? 'disponible',
    );
    expect(garde.map((l) => l.properties.id)).toEqual(['a2']);
  });

  it('produit une image SVG embarquée', () => {
    expect(urlPicto('indisponible', '#d32f2f')).toMatch(/^data:image\/svg\+xml/);
  });
});
