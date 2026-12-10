import { describe, expect, it } from 'vitest';
import { buildMockNetwork } from '../api/mock/data/network';
import { splitNetwork } from '../utils/network';
import { avancement, calendrierApparition, portionTrace } from './apparition';

const { lignes, postes } = splitNetwork(buildMockNetwork());

describe('calendrierApparition', () => {
  const cal = calendrierApparition(lignes, postes);

  it('fait apparaître chaque poste et chaque ligne, en 2,5 s au plus', () => {
    expect(cal.postes.size).toBe(postes.length);
    expect(cal.lignes.size).toBe(lignes.length);
    expect(cal.fin).toBeGreaterThan(0);
    expect(cal.fin).toBeLessThanOrEqual(2600);
  });

  it('part d’un seul poste, au centre du maillage', () => {
    expect([...cal.postes.values()].filter((t) => t === 0)).toHaveLength(1);
  });

  it('trace chaque ligne depuis le poste atteint en premier, qu’elle relie au suivant', () => {
    for (const l of lignes) {
      const a = cal.postes.get(l.properties.poste_a) ?? NaN;
      const b = cal.postes.get(l.properties.poste_b) ?? NaN;
      const apparition = cal.lignes.get(l.properties.id);
      expect(apparition?.debut).toBe(Math.min(a, b));
      expect(apparition?.depuisB).toBe(b < a);
      // Le poste d'arrivée apparaît quand le tracé le touche (ou était déjà là).
      expect(Math.max(a, b)).toBeLessThanOrEqual(
        (apparition?.debut ?? 0) + (apparition?.duree ?? 0),
      );
    }
  });
});

describe('avancement', () => {
  const a = { debut: 100, duree: 200, depuisB: false };
  it('vaut 0 avant le départ, 1 à la fin, et croît entre les deux', () => {
    expect(avancement(a, 50)).toBe(0);
    expect(avancement(a, 300)).toBe(1);
    expect(avancement(a, 150)).toBeGreaterThan(0);
    expect(avancement(a, 150)).toBeLessThan(avancement(a, 250));
  });
});

describe('portionTrace', () => {
  const trace = [
    [9, 42, 100],
    [9, 42.5, 200],
    [9, 43, 300],
  ];

  it('rend le tracé entier à 1 et rien à 0', () => {
    expect(portionTrace(trace, 1, false)).toBe(trace);
    expect(portionTrace(trace, 0, false)).toEqual([]);
  });

  it('coupe au bon endroit, altitude comprise', () => {
    expect(portionTrace(trace, 0.25, false)).toEqual([
      [9, 42, 100],
      [9, 42.25, 150],
    ]);
  });

  it('depuis la fin, garde le sens du tracé', () => {
    expect(portionTrace(trace, 0.75, true)).toEqual([
      [9, 42.25, 150],
      [9, 42.5, 200],
      [9, 43, 300],
    ]);
  });
});
