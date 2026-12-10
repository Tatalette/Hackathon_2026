import { describe, expect, it } from 'vitest';
import { buildMockNetwork } from '../api/mock/data/network';
import { splitNetwork } from '../utils/network';
import { calendrierApparition, horodatage } from './apparition';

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

describe('horodatage', () => {
  const trace = [
    [9, 42],
    [9, 42.5],
    [9, 43],
  ];
  const a = { debut: 100, duree: 300, depuisB: false };

  it('va du début à la fin de la liaison, en croissant', () => {
    const t = horodatage(trace, a);
    expect(t).toHaveLength(3);
    expect(t[0]).toBe(100);
    expect(t[2]).toBeCloseTo(400);
    expect(t[1]).toBeGreaterThan(100);
    // Ralenti en fin de tracé : la première moitié est tracée en moins de la moitié du temps.
    expect(t[1]).toBeLessThan(250);
  });

  it('depuis poste_b, le dernier point apparaît en premier', () => {
    const t = horodatage(trace, { ...a, depuisB: true });
    expect(t[2]).toBe(100);
    expect(t[0]).toBeCloseTo(400);
  });

  it('sans calendrier, tout est affiché d’emblée', () => {
    expect(horodatage(trace, undefined)).toEqual([0, 0, 0]);
  });
});
