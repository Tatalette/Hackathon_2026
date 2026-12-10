import { describe, expect, it } from 'vitest';
import { coutLignesMock } from '../api/mock/data/cout';
import { formatEuros, lignesPourCout } from './coutLignes';
import type { SimNetwork } from './model';

const sim: SimNetwork = {
  postes: [
    { id: 'Sim1', name: 'A', lon: 9.0, lat: 42.0, is_source: true },
    { id: 'Sim2', name: 'B', lon: 9.0, lat: 42.1, is_source: false },
  ],
  lignes: [
    { id: 'Sim1-Sim2', posteA: 'Sim1', posteB: 'Sim2', horsService: null, origine: null },
    { id: 'Sim1-Absent', posteA: 'Sim1', posteB: 'Absent', horsService: null, origine: null },
  ],
  groupes: [],
};

describe('coût des lignes simulées', () => {
  it('envoie chaque ligne avec la position de ses deux postes', () => {
    expect(lignesPourCout(sim)).toEqual([
      { id: 'Sim1-Sim2', poste_a: { lat: 42.0, lon: 9.0 }, poste_b: { lat: 42.1, lon: 9.0 } },
    ]);
  });

  it('le mock calcule comme le backend : longueur × sinuosité, coût au km + 2 cellules', () => {
    const [c] = coutLignesMock(lignesPourCout(sim)).lignes;
    expect(c?.longueur_km).toBeCloseTo(11.12 * 1.2, 1);
    expect(c?.cellules_eur).toBe(1_800_000);
    expect(c?.cout_aerien_eur).toBeLessThan(c?.cout_souterrain_eur ?? 0);
  });

  it('formate les montants en M€ et k€', () => {
    expect(formatEuros(12_400_000).replace(/\s/g, ' ')).toBe('12,4 M€');
    expect(formatEuros(850_000).replace(/\s/g, ' ')).toBe('850 k€');
  });
});
