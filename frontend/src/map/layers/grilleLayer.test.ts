import { describe, expect, it } from 'vitest';
import type { Terre } from '../terre';
import { creerGrille, enMer, grilleValable, pasGrille } from './grilleLayer';

describe('quadrillage du mode simulation', () => {
  it('affine le pas quand on zoome', () => {
    expect(pasGrille(8)).toBeGreaterThan(pasGrille(10));
    expect(pasGrille(9)).toBe(pasGrille(8) / 2);
  });

  it('couvre la vue avec une marge et ne se recrée que si besoin', () => {
    const vue: [number, number, number, number] = [8.5, 41.4, 9.6, 43];
    const pas = pasGrille(8);
    const g = creerGrille(pas, vue);
    expect(g.zone[0]).toBeLessThan(vue[0]);
    expect(g.zone[3]).toBeGreaterThan(vue[3]);
    expect(grilleValable(g, pas, vue)).toBe(true);
    expect(grilleValable(g, pas / 2, vue)).toBe(false);
    expect(grilleValable(g, pas, [0, 0, 1, 1])).toBe(false);
  });

  it('coupe les traits sur la terre et garde la mer', () => {
    // « Île » carrée de 9,0 à 9,2 de longitude et de 42,0 à 42,2 de latitude.
    const terre: Terre = {
      zone: [8.9, 41.9, 9.3, 42.3],
      estTerre: (lon, lat) => lon >= 9 && lon <= 9.2 && lat >= 42 && lat <= 42.2,
    };
    const morceaux = enMer(9.1, 41.5, 42.5, true, terre);
    expect(morceaux).toHaveLength(2);
    expect(morceaux[0]?.[0]).toEqual([9.1, 41.5]);
    expect(morceaux[0]?.[1]?.[1]).toBeCloseTo(42, 2);
    expect(morceaux[1]?.[0]?.[1]).toBeCloseTo(42.2, 2);
    expect(morceaux[1]?.[1]).toEqual([9.1, 42.5]);
    // Un parallèle au nord de l'île reste entier.
    expect(enMer(42.4, 8, 10, false, terre)).toEqual([
      [
        [8, 42.4],
        [10, 42.4],
      ],
    ]);
  });
});
