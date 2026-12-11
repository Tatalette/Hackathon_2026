import { describe, expect, it } from 'vitest';
import { buildMockNetwork } from '../api/mock/data/network';
import { statutsPostes } from '../utils/alimentation';
import { type SimNetwork, fromNetwork } from './model';
import { type Hypotheses, chercherEmplacement, distanceKm, postesFragiles } from './posteOptimal';

const h: Hypotheses = {
  sinuosite: 1.2,
  aerien_eur_km: 700_000,
  souterrain_eur_km: 1_800_000,
  cellule_eur: 900_000,
};
const ligne = (a: string, b: string) => ({
  id: `${a}-${b}`,
  posteA: a,
  posteB: b,
  horsService: null,
  origine: null,
});
/** Deux postes en antenne au bout d'une source. */
const antennes: SimNetwork = {
  postes: [
    { id: 'S', name: 'Source', lon: 9, lat: 42, is_source: true },
    { id: 'A', name: 'A', lon: 9.3, lat: 42.1, is_source: false },
    { id: 'B', name: 'B', lon: 9.3, lat: 41.9, is_source: false },
  ],
  lignes: [ligne('S', 'A'), ligne('S', 'B')],
  groupes: [],
};
const boucle: SimNetwork = { ...antennes, lignes: [...antennes.lignes, ligne('A', 'B')] };

describe('postesFragiles', () => {
  it('suit la même règle que statutsPostes', () => {
    const sim = fromNetwork(buildMockNetwork(), new Map());
    for (let retire = 0; retire < sim.lignes.length; retire++) {
      const lignes = sim.lignes.filter((_, i) => i !== retire);
      const attendus = statutsPostes(
        sim.postes,
        lignes.map((l) => l.id),
      )
        .filter((p) => p.statut !== 'alimente')
        .map((p) => p.id);
      const obtenus = postesFragiles(
        sim.postes,
        lignes.map((l) => [l.posteA, l.posteB]),
      );
      expect([...obtenus].sort()).toEqual(attendus.sort());
    }
  });
});

describe('chercherEmplacement', () => {
  it('sécurise les deux antennes, entre elles, sans coller un poste existant', () => {
    const e = chercherEmplacement(antennes, h, () => true);
    expect(e?.voisins.sort()).toEqual(['A', 'B']);
    expect(e?.securises.sort()).toEqual(['A', 'B']);
    expect(e?.lon).toBeCloseTo(9.3, 1);
    for (const p of antennes.postes) if (e) expect(distanceKm(p, e)).toBeGreaterThanOrEqual(3);
    // Relier directement A et B protège autant, sans payer deux cellules de plus.
    expect(e?.ligneDirecte).toMatchObject({ posteA: 'A', posteB: 'B' });
  });

  it('reste à terre et dans la zone demandée', () => {
    const e = chercherEmplacement(antennes, h, (lon) => lon < 9.28);
    if (e) expect(e.lon).toBeLessThan(9.28);
    const pres = chercherEmplacement(antennes, h, () => true, { lon: 9.3, lat: 42.05 });
    expect(pres && distanceKm(pres, { lon: 9.3, lat: 42.05 })).toBeLessThanOrEqual(15);
  });

  it('ne propose rien si aucun poste n’est fragile', () => {
    expect(chercherEmplacement(boucle, h, () => true)).toBeNull();
  });
});
