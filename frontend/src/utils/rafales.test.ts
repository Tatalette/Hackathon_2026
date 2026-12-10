import { describe, expect, it } from 'vitest';
import type { MeteoGrille } from '../types/api';
import { demain, maxSurJour, rafalesDemain, rafalesParLigne } from './rafales';

/** Grille 3 × 3 (lat 42.0–42.2, lon 9.0–9.2), deux jours de deux instants. */
function grille(): MeteoGrille {
  const plat = (v: number) => [
    [v, v, v],
    [v, v, v],
    [v, v, v],
  ];
  const pic = plat(40);
  pic[2] = [40, 40, 120]; // maille nord-est (42.2, 9.2)
  return {
    source: 'test',
    modele: 'test',
    genere_le: '2026-12-10T08:00',
    instants: ['2026-12-10T00:00', '2026-12-10T12:00', '2026-12-11T00:00', '2026-12-11T12:00'],
    lats: [42.0, 42.1, 42.2],
    lons: [9.0, 9.1, 9.2],
    unites: { g: 'km/h' },
    valeurs: { g: [plat(90), plat(30), plat(50), pic] },
  };
}

describe('demain', () => {
  it('renvoie la date locale du lendemain', () => {
    expect(demain(new Date(2026, 11, 31, 22))).toBe('2027-01-01');
  });
});

describe('maxSurJour', () => {
  it('garde le maximum de chaque maille sur les instants du jour', () => {
    const max = maxSurJour(grille(), 'g', '2026-12-11');
    expect(max?.[0]?.[0]).toBe(50);
    expect(max?.[2]?.[2]).toBe(120);
  });

  it('renvoie null si le jour ou la variable manquent', () => {
    expect(maxSurJour(grille(), 'g', '2026-12-25')).toBeNull();
    expect(maxSurJour(grille(), 'x', '2026-12-11')).toBeNull();
  });
});

describe('rafalesParLigne', () => {
  it('prend la rafale maximale le long de la ligne', () => {
    const r = rafalesParLigne(
      grille(),
      'g',
      [
        {
          id: 'sud',
          coordinates: [
            [9.0, 42.0],
            [9.2, 42.0],
          ],
        },
        {
          id: 'diagonale',
          coordinates: [
            [9.0, 42.0],
            [9.2, 42.2],
          ],
        },
      ],
      '2026-12-11',
    );
    expect(r.get('sud')).toBe(50);
    expect(r.get('diagonale')).toBe(120);
  });

  it('ignore les lignes hors de la grille', () => {
    const r = rafalesParLigne(
      grille(),
      'g',
      [
        {
          id: 'loin',
          coordinates: [
            [5, 40],
            [5.1, 40],
          ],
        },
      ],
      '2026-12-11',
    );
    expect(r.has('loin')).toBe(false);
  });
});

describe('rafalesDemain', () => {
  it('calcule sur le lendemain de la date donnée', () => {
    const { jour, rafales } = rafalesDemain(
      grille(),
      'g',
      [
        {
          properties: { id: 'a' },
          geometry: {
            coordinates: [
              [9.0, 42.0],
              [9.0, 42.1],
            ],
          },
        },
      ],
      new Date(2026, 11, 10, 9),
    );
    expect(jour).toBe('2026-12-11');
    expect(rafales.get('a')).toBe(50);
  });
});
