import { describe, expect, it } from 'vitest';
import type { LigneFeature, MeteoGrille, PosteFeature } from '../types/api';
import { fenetreAutour, heureCourante, heureScenario, indiceDe, isoLocal } from './useMeteo';
import {
  alertesVent,
  libelleAlerte,
  menacesVent,
  niveauDanger,
  type Ouvrage,
  ouvragesHtb,
} from './danger';
import {
  cellulesInterpolees,
  cellulesOrage,
  iconeMaille,
  iconesZones,
  pistesOrage,
  type Seuils,
  valeur,
  ventEn,
} from './grille';
import {
  aleatoire,
  altitudesNuage,
  type Bouffee,
  avancerFilets,
  creerFilets,
  DUREE_TRACE_S,
  type Eclair,
  eclair,
  eclairerBouffee,
  nuage,
  rayonNuageKm,
  tirageVent,
} from './scene3d';

const SEUILS: Seuils = {
  rafales_kmh: { vigilance: 70, critique: 100 },
  codes_orage: [95, 96, 99],
  codes_orage_critique: [96, 99],
  cape_orage_jkg: 1000,
  pluie_orage_mm: 2,
};

/** Grille 4 × 5 (lats 42.0 → 42.3, lons 9.0 → 9.4), 2 instants ; `f(t, i, j)` pour chaque variable. */
function grille(
  champs: Partial<Record<string, (t: number, i: number, j: number) => number>>,
): MeteoGrille {
  const lats = [42.0, 42.1, 42.2, 42.3];
  const lons = [9.0, 9.1, 9.2, 9.3, 9.4];
  const instants = ['2026-12-11T03:00:00', '2026-12-11T14:00:00'];
  const valeurs = Object.fromEntries(
    Object.entries(champs).map(([v, f]) => [
      v,
      instants.map((_, t) =>
        lats.map((_, i) =>
          lons.map((_, j) => (f as (t: number, i: number, j: number) => number)(t, i, j)),
        ),
      ),
    ]),
  );
  return {
    source: 'test',
    modele: 'test',
    genere_le: '',
    instants,
    lats,
    lons,
    unites: {},
    valeurs,
  };
}

describe('icônes', () => {
  it("suit les règles d'orage du backend : code WMO, ou CAPE forte avec pluie", () => {
    const g = grille({
      weather_code: (_, i, j) => (i === 0 && j === 0 ? 95 : 3),
      cape: (_, i, j) => (i === 1 && j === 1 ? 1500 : 0),
      precipitation: (_, i, j) => (i === 1 && j === 1 ? 3 : i === 2 && j === 2 ? 1 : 0),
      wind_gusts_10m: (_, i, j) => (i === 3 && j === 4 ? 80 : 20),
    });
    expect(iconeMaille(g, 0, 0, 0, SEUILS)).toBe('orage');
    expect(iconeMaille(g, 0, 1, 1, SEUILS)).toBe('orage');
    expect(iconeMaille(g, 0, 2, 2, SEUILS)).toBe('pluie');
    expect(iconeMaille(g, 0, 3, 4, SEUILS)).toBe('vent');
    expect(iconeMaille(g, 0, 3, 0, SEUILS)).toBe('nuage');
  });

  it('soleil le jour, lune la nuit', () => {
    const g = grille({ weather_code: () => 0 });
    expect(iconeMaille(g, 0, 0, 0, SEUILS)).toBe('lune'); // 03 h
    expect(iconeMaille(g, 1, 0, 0, SEUILS)).toBe('soleil'); // 14 h
  });

  it('une zone prend l’icône la plus marquante et la rafale maximale de ses mailles', () => {
    const g = grille({
      weather_code: (_, i, j) => (i === 1 && j === 1 ? 95 : 0),
      wind_gusts_10m: (_, i, j) => (i === 0 && j === 1 ? 90 : 30),
    });
    const zones = iconesZones(g, 1, SEUILS, 2);
    expect(zones).toHaveLength(6); // 2 rangs × 3 colonnes de blocs
    const premiere = zones[0];
    expect(premiere?.icone).toBe('orage');
    expect(premiere?.rafale).toBe(90);
    expect(premiere?.lat).toBeCloseTo(42.05);
    expect(iconesZones(g, 1, SEUILS, 2, (lon) => lon < 9.15)).toHaveLength(2);
  });
});

describe('cellules d’orage', () => {
  it('regroupe les mailles voisines (y compris en diagonale) et repère la grêle', () => {
    const orage = new Set(['0,0', '1,1', '3,4']);
    const g = grille({
      weather_code: (_, i, j) => (orage.has(`${i},${j}`) ? (i === 3 ? 99 : 95) : 0),
      precipitation: (_, i, j) => (i === 1 && j === 1 ? 20 : 0),
    });
    const cellules = cellulesOrage(g, 0, SEUILS);
    expect(cellules).toHaveLength(2);
    const [grande, petite] = cellules;
    expect(grande?.mailles).toBe(2);
    expect(grande?.grele).toBe(false);
    // Centre attiré par la maille la plus pluvieuse.
    expect(grande?.lat).toBeGreaterThan(42.05);
    expect(petite?.grele).toBe(true);
    expect(petite?.rayonKm).toBeGreaterThan(4);
    expect(petite?.rayonKm).toBeLessThan(7);
  });
});

describe('vent', () => {
  it('un vent de sud-ouest (220°) pousse l’air vers le nord-est', () => {
    const g = grille({
      wind_speed_10m: () => 50,
      wind_gusts_10m: () => 80,
      wind_direction_10m: () => 220,
    });
    const v = ventEn(g, 0, 9.15, 42.15);
    expect(v?.u).toBeGreaterThan(0);
    expect(v?.v).toBeGreaterThan(0);
    expect(Math.hypot(v?.u ?? 0, v?.v ?? 0)).toBeCloseTo(50);
    expect(v?.rafale).toBeCloseTo(80);
    expect(ventEn(g, 0, 8.0, 42.15)).toBeNull();
  });
});

describe('temps continu', () => {
  it('interpole entre deux heures : linéaire, direction sur le cercle, code à l’heure proche', () => {
    const g = grille({
      wind_gusts_10m: (t) => (t === 0 ? 40 : 100),
      wind_direction_10m: (t) => (t === 0 ? 350 : 10),
      weather_code: (t) => (t === 0 ? 3 : 95),
    });
    expect(valeur(g, 'wind_gusts_10m', 0.25, 0, 0)).toBeCloseTo(55);
    expect(valeur(g, 'wind_direction_10m', 0.5, 0, 0)).toBeCloseTo(0);
    expect(valeur(g, 'weather_code', 0.4, 0, 0)).toBe(3);
    expect(valeur(g, 'weather_code', 0.6, 0, 0)).toBe(95);
    expect(valeur(g, 'wind_gusts_10m', 1, 0, 0)).toBe(100);
  });

  it('une cellule d’orage garde sa piste et glisse d’une heure à l’autre', () => {
    // Orage sur la maille (1, 1) à la 1re heure, (1, 2) à la 2e : même cellule, 8 km plus à l’est.
    const g = grille({ weather_code: (t, i, j) => (i === 1 && j === 1 + t ? 95 : 0) });
    const [h0, h1] = pistesOrage(g, SEUILS);
    expect(h0?.[0]?.piste).toBe(h1?.[0]?.piste);
    const milieu = cellulesInterpolees(g, 0.5, SEUILS);
    expect(milieu).toHaveLength(1);
    expect(milieu[0]?.lon).toBeCloseTo(9.15);
    expect(milieu[0]?.opacite).toBe(1);
  });

  it('un orage qui naît apparaît en fondu, un orage qui finit s’efface', () => {
    const g = grille({ weather_code: (t, i, j) => (t === 0 && i === 0 && j === 0 ? 95 : 0) });
    const fin = cellulesInterpolees(g, 0.75, SEUILS);
    expect(fin[0]?.opacite).toBeCloseTo(0.25);
    const naissance = grille({
      weather_code: (t, i, j) => (t === 1 && i === 3 && j === 4 ? 95 : 0),
    });
    expect(cellulesInterpolees(naissance, 0.25, SEUILS)[0]?.opacite).toBeCloseTo(0.25);
  });
});

describe('filets de vent (3D)', () => {
  // Rafales fortes à l’est de la grille, faibles à l’ouest ; vent d’ouest.
  const g = grille({
    wind_speed_10m: (_, __, j) => (j >= 3 ? 60 : 10),
    wind_gusts_10m: (_, __, j) => (j >= 3 ? 110 : 15),
    wind_direction_10m: () => 270,
  });
  const vent = (lon: number, lat: number) => ventEn(g, 0, lon, lat);
  const sol = () => 300;

  it('partent là où le vent souffle et tracent une ligne dans son sens', () => {
    const rng = aleatoire(7);
    const tirer = tirageVent(g, 0, 49, 70);
    const filets = creerFilets(400, tirer, sol, 2, rng);
    expect(filets.every((f) => f.visible && f.lon >= 9.25 && f.lon <= 9.4)).toBe(true);
    // Au-dessus du sol (300 m × 2), sans monter bien haut.
    expect(filets.every((f) => f.z > 600 && f.z < 600 + 1100)).toBe(true);

    // Filets loin du bord est (au-delà, le vent n’est pas connu et ils repartent ailleurs).
    const suivis = filets
      .filter((f) => f.lon < 9.36)
      .slice(0, 50)
      .map((f) => ({ ...f, age: 0, vie: 100 }));
    expect(suivis).toHaveLength(50);
    for (let k = 1; k <= 10; k++)
      avancerFilets(suivis, vent, 0.03, k * 0.03, tirer, sol, 2, rng, 49);
    // Une ligne lisse vers l’est : chaque point est à l’est du précédent.
    const lisses = suivis.filter((f) =>
      f.trace.every((p, n) => n === 0 || p[0] > (f.trace[n - 1]?.[0] ?? 0)),
    );
    expect(lisses.length).toBeGreaterThan(45);
    expect(suivis.every((f) => f.trace.length === f.instants.length)).toBe(true);
    // La trace ne garde que les dernières secondes.
    avancerFilets(suivis, vent, 0.03, 5, tirer, sol, 2, rng, 49);
    expect(suivis.every((f) => !f.visible || (f.instants[0] ?? 5) >= 5 - DUREE_TRACE_S)).toBe(true);
  });

  it('pas de filet là où le vent est calme', () => {
    const rng = aleatoire(3);
    const calme = grille({ wind_gusts_10m: () => 20, wind_speed_10m: () => 10 });
    const filets = creerFilets(50, tirageVent(calme, 0, 49, 70), sol, 1, rng);
    expect(filets.every((f) => !f.visible)).toBe(true);
    // Un filet poussé dans une zone calme s’efface en moins d’une demi-seconde.
    const tirer = tirageVent(g, 0, 49, 70);
    const [filet] = creerFilets(1, tirer, sol, 1, rng);
    if (!filet) throw new Error('filet attendu');
    Object.assign(filet, { lon: 9.05, lat: 42.15, age: 0, vie: 100 });
    avancerFilets([filet], vent, 0.05, 0.05, tirer, sol, 1, rng, 49);
    expect(filet.vie).toBeLessThan(0.5);
  });
});

describe('panneaux danger', () => {
  // Vent violent à l’est (95 km/h), faible à l’ouest (30 km/h).
  const g = grille({ wind_gusts_10m: (_, __, j) => (j >= 3 ? 95 : 30) });
  const ouvrages: Ouvrage[] = [
    {
      id: 'L1',
      type: 'ligne',
      libelle: 'Aa – Bb',
      points: [
        [9.0, 42.1],
        [9.2, 42.1],
        [9.35, 42.1],
      ],
    },
    { id: 'P1', type: 'poste', libelle: 'Bb', points: [[9.36, 42.12]] },
    {
      id: 'L2',
      type: 'ligne',
      libelle: 'Cc – Dd',
      points: [
        [9.0, 42.2],
        [9.1, 42.2],
      ],
    },
  ];

  it('repère les ouvrages exposés au vent violent, au point le plus exposé', () => {
    const menaces = menacesVent(g, 0, SEUILS, ouvrages);
    expect(menaces.map((m) => m.id).sort()).toEqual(['L1', 'P1']);
    const l1 = menaces.find((m) => m.id === 'L1');
    expect([l1?.lon, l1?.lat, l1?.rafale]).toEqual([9.35, 42.1, 95]);
  });

  it('un panneau par groupe de menaces proches, libellé par l’ouvrage le plus exposé', () => {
    const menaces = menacesVent(g, 0, SEUILS, ouvrages);
    const [alerte, ...autres] = alertesVent(menaces);
    expect(autres).toEqual([]);
    expect(alerte?.menaces.map((m) => m.id)).toEqual(['L1', 'P1']);
    expect(alerte && libelleAlerte(alerte)).toBe('Aa – Bb +1\nRafales 95 km/h');
    expect(alerte && libelleAlerte(alerte, false)).toBe('Aa – Bb +1');
    const loin = { ...menaces[0], id: 'L9', lat: 42.6 } as (typeof menaces)[number];
    expect(alertesVent([...menaces, loin])).toHaveLength(2);
  });

  it('couleur du panneau : jaune de 70 à 90 km/h, orange de 90 à 110, rouge au-delà', () => {
    expect([70, 89, 90, 110, 111, 140].map(niveauDanger)).toEqual([
      'jaune',
      'jaune',
      'orange',
      'orange',
      'rouge',
      'rouge',
    ]);
  });

  it('les deux circuits d’une liaison ne font qu’un ouvrage', () => {
    const ligne = (id: string, circuit: 'A' | 'B') =>
      ({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [9.0, 42.0],
            [9.1, 42.0],
          ],
        },
        properties: { kind: 'ligne', id, poste_a: 'X', poste_b: 'Y', circuit, liaison: 'X-Y' },
      }) as unknown as LigneFeature;
    const poste = {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [9.0, 42.0] },
      properties: { kind: 'poste', id: 'X' },
    } as unknown as PosteFeature;
    const liste = ouvragesHtb([ligne('X-Y_A', 'A'), ligne('X-Y_B', 'B')], [poste], new Map());
    expect(liste.map((o) => [o.type, o.id])).toEqual([
      ['poste', 'X'],
      ['ligne', 'X-Y'],
    ]);
    // Tracé échantillonné tous les kilomètres environ (≈ 8 km ici).
    expect(liste[1]?.points.length).toBeGreaterThan(8);
  });
});

describe('scène 3D', () => {
  const cellule = {
    lon: 9.1,
    lat: 42.1,
    rayonKm: 10,
    intensite: 0.8,
    grele: false,
    rafaleMax: 90,
    mailles: 8,
  };

  /** Décalage (est, nord) en km d'un point par rapport au centre de la cellule. */
  const ecartKm = ([lon, lat]: readonly number[]): [number, number] => [
    ((lon ?? 0) - cellule.lon) * 111.2 * Math.cos((cellule.lat * Math.PI) / 180),
    ((lat ?? 0) - cellule.lat) * 111.2,
  ];

  it('nuage simple et peu épais : au-dessus des reliefs, base sombre, sommet clair', () => {
    const bouffees = nuage(cellule, 2);
    expect(bouffees.length).toBeGreaterThan(40);
    const { base, sommet } = altitudesNuage(cellule, 2);
    expect(base).toBeGreaterThan(2 * 2000);
    expect(sommet - base).toBeLessThanOrEqual(2000);
    // Assez dense pour paraître opaque une fois les bouffées superposées, sans l'être une à une.
    const alphas = bouffees.map((b) => b.couleur[3]);
    expect(Math.max(...alphas)).toBeLessThan(230);
    expect(Math.min(...alphas)).toBeGreaterThan(150);
    expect(bouffees.every((b) => b.position[2] >= base && b.position[2] <= sommet)).toBe(true);
    // Triées du bas vers le haut ; le haut est plus clair que le bas.
    const z = bouffees.map((b) => b.position[2]);
    expect(z).toEqual([...z].sort((a, b) => a - b));
    expect(bouffees[bouffees.length - 1]?.couleur[0] ?? 0).toBeGreaterThan(
      bouffees[0]?.couleur[0] ?? 0,
    );
  });

  it('nuage rond, moitié moins grand que la cellule', () => {
    const points = nuage(cellule, 2).map((b) => ecartKm(b.position));
    const R = rayonNuageKm(cellule);
    expect(Math.max(...points.map(([x, y]) => Math.hypot(x, y)))).toBeLessThan(R * 0.5);
    // Rond : la dispersion est la même dans toutes les directions.
    const n = points.length;
    const mx = points.reduce((s, [x]) => s + x, 0) / n;
    const my = points.reduce((s, [, y]) => s + y, 0) / n;
    const sxx = points.reduce((s, [x]) => s + (x - mx) ** 2, 0) / n;
    const syy = points.reduce((s, [, y]) => s + (y - my) ** 2, 0) / n;
    const sxy = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / n;
    const d = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2);
    expect(((sxx + syy) / 2 + d) / ((sxx + syy) / 2 - d)).toBeLessThan(1.6);
  });

  it('un éclair part du nuage, descend au sol et éclaire les bouffées proches de son départ', () => {
    const flashs = Array.from({ length: 400 }, (_, k) => eclair(cellule, 2, k * 0.05));
    const visibles = flashs.filter((e) => e !== null);
    expect(visibles.length).toBeGreaterThan(0);
    expect(visibles.length).toBeLessThan(flashs.length * 0.35);
    // Points de départ différents d'un flash à l'autre.
    expect(new Set(visibles.map((e) => e.origine.join())).size).toBeGreaterThan(1);
    const e = visibles.find((x) => x.intensite === 1) as Eclair;
    const { base, sommet } = altitudesNuage(cellule, 2);
    expect(e.origine[2]).toBeGreaterThanOrEqual(base);
    expect(e.origine[2]).toBeLessThanOrEqual(sommet);
    // Le départ est dans le nuage, lui-même moitié moins grand que la cellule.
    const [ox, oy] = ecartKm(e.origine);
    expect(Math.hypot(ox, oy)).toBeLessThan(rayonNuageKm(cellule) * 0.5);
    const tronc = e.chemins[0] ?? [];
    expect(tronc[0]).toEqual(e.origine);
    expect(tronc[tronc.length - 1]?.[2]).toBe(0);
    expect(e.chemins.length).toBe(3); // tronc + deux ramifications

    const proche: Bouffee = { position: e.origine, tailleM: 5000, couleur: [70, 70, 90, 230] };
    const loin: Bouffee = { ...proche, position: [e.origine[0] + 0.5, e.origine[1], e.origine[2]] };
    expect(eclairerBouffee(proche, e, 12)[0]).toBeGreaterThan(200);
    expect(eclairerBouffee(loin, e, 12)[0]).toBe(70);
    expect(eclairerBouffee(proche, null, 12)).toEqual([70, 70, 90, 230]);
  });
});

describe('heure consultée sur la période m-3 → j+5', () => {
  it('position de l’heure dans la fenêtre chargée, bornée à ses instants', () => {
    const g = grille({}); // instants : 11/12 3 h et 14 h
    const ms = (iso: string) => new Date(iso).getTime();
    expect(indiceDe(g, ms('2026-12-11T03:00:00'))).toBe(0);
    expect(indiceDe(g, ms('2026-12-11T08:30:00'))).toBe(0.5);
    expect(indiceDe(g, ms('2026-12-01T00:00:00'))).toBe(0);
    expect(indiceDe(g, ms('2026-12-20T00:00:00'))).toBe(1);
  });

  it('fenêtre de la veille 0 h au lendemain 23 h, et heure ronde courante', () => {
    expect(fenetreAutour(new Date('2026-12-10T14:25:00').getTime())).toEqual({
      debut: '2026-12-09T00:00:00',
      fin: '2026-12-11T23:00:00',
    });
    expect(isoLocal(heureCourante(new Date('2026-12-10T14:25:00')))).toBe('2026-12-10T14:00:00');
  });
});

describe('heureScenario', () => {
  // Scénario du 11/12 17 h au 12/12 11 h (heure locale).
  const debut = new Date(2026, 11, 11, 17).getTime();
  it.each([
    [17, new Date(2026, 11, 11, 17)],
    [23, new Date(2026, 11, 11, 23)],
    [0, new Date(2026, 11, 12, 0)],
    [11, new Date(2026, 11, 12, 11)],
  ])('%i h de la timeline → %s', (h, attendu) => {
    expect(heureScenario(debut, h)).toBe(attendu.getTime());
  });
});
