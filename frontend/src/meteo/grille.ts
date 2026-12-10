/**
 * Lecture de la grille météo du backend (`GET /meteo/grille`) pour l'affichage.
 * Fonctions pures, testées : couleurs des rafales, icône de chaque zone, cellules d'orage,
 * vent en un point.
 *
 * Grille : `valeurs[variable][instant][indice lat][indice lon]`, lats et lons croissantes.
 * Une variable absente (données factices partielles) vaut 0 partout.
 */
import type { MeteoGrille, MeteoUiConfig } from '../types/api';
import type { Rgba } from '../utils/color';

export const VARIABLES_METEO = [
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'precipitation',
  'cape',
  'weather_code',
] as const;
export type VariableMeteo = (typeof VARIABLES_METEO)[number];

export type Seuils = MeteoUiConfig['seuils'];

/** Valeur brute d'une maille à une heure entière ; 0 si la variable ou la maille manque. */
function brut(g: MeteoGrille, v: VariableMeteo, t: number, i: number, j: number): number {
  const x = g.valeurs[v]?.[t]?.[i]?.[j];
  return typeof x === 'number' && Number.isFinite(x) ? x : 0;
}

/**
 * Valeur d'une maille à l'instant `t`, exprimé en heures depuis le début de la grille ; `t` peut
 * être fractionnaire (4,5 = à mi-chemin entre la 5e et la 6e heure) : les valeurs sont alors
 * interpolées linéairement entre les deux heures, ce qui rend l'animation continue.
 * Le code temps (catégoriel) prend l'heure la plus proche ; la direction du vent est interpolée
 * sur le cercle (de 350° à 10°, on passe par 0°, pas par 180°).
 */
export function valeur(g: MeteoGrille, v: VariableMeteo, t: number, i: number, j: number): number {
  const n = g.instants.length;
  const t0 = Math.max(0, Math.min(n - 1, Math.floor(t)));
  const t1 = Math.min(n - 1, t0 + 1);
  const f = Math.max(0, Math.min(1, t - t0));
  if (f === 0 || t0 === t1) return brut(g, v, t0, i, j);
  if (v === 'weather_code') return brut(g, v, f < 0.5 ? t0 : t1, i, j);
  const a = brut(g, v, t0, i, j);
  const b = brut(g, v, t1, i, j);
  if (v === 'wind_direction_10m') {
    const ecart = ((((b - a) % 360) + 540) % 360) - 180;
    return (a + ecart * f + 360) % 360;
  }
  return a + (b - a) * f;
}

/** Pas de la grille (degrés) ; 0,1° par défaut. */
export function pasGrille(g: MeteoGrille): { dLat: number; dLon: number } {
  const dLat = (g.lats[1] ?? 0) - (g.lats[0] ?? 0) || 0.1;
  const dLon = (g.lons[1] ?? 0) - (g.lons[0] ?? 0) || 0.1;
  return { dLat, dLon };
}

/** Indice de l'instant le plus proche de `maintenant` (premier instant à venir, sinon 0). */
export function indiceMaintenant(g: MeteoGrille, maintenant: Date = new Date()): number {
  const heure = new Date(maintenant);
  heure.setMinutes(0, 0, 0);
  const k = g.instants.findIndex((iso) => new Date(iso).getTime() >= heure.getTime());
  return k < 0 ? 0 : k;
}

/* ------------------------------------------------------------------ */
/* Couleurs des rafales (carte de chaleur, façon carte de vigilance)   */
/* ------------------------------------------------------------------ */

/**
 * Paliers de couleur. Les paliers 3 et 4 sont recalés sur les seuils de vigilance et critique
 * du backend. Sous 35 km/h la carte reste transparente : le vent faible ne masque pas le fond, et
 * le bord de la grille ne se voit pas.
 */
function paliers(seuils: Seuils): [number, Rgba][] {
  const { vigilance, critique } = seuils.rafales_kmh;
  return [
    [35, [130, 205, 110, 0]],
    [50, [130, 205, 110, 80]],
    [(50 + vigilance) / 2, [235, 225, 80, 130]],
    [vigilance, [250, 160, 50, 160]],
    [critique, [225, 45, 40, 180]],
    [critique + 30, [150, 40, 160, 190]],
  ];
}

/** Couleur d'une rafale (km/h), interpolée entre les paliers. */
export function couleurRafale(kmh: number, seuils: Seuils): Rgba {
  const p = paliers(seuils);
  const premier = p[0] as [number, Rgba];
  const dernier = p[p.length - 1] as [number, Rgba];
  if (kmh <= premier[0]) return [...premier[1]] as Rgba;
  if (kmh >= dernier[0]) return [...dernier[1]] as Rgba;
  for (let k = 1; k < p.length; k++) {
    const [v1, c1] = p[k] as [number, Rgba];
    const [v0, c0] = p[k - 1] as [number, Rgba];
    if (kmh <= v1) {
      const f = (kmh - v0) / (v1 - v0);
      return c0.map((c, n) => Math.round(c + ((c1[n] ?? c) - c) * f)) as Rgba;
    }
  }
  return [...dernier[1]] as Rgba;
}

/** Paliers affichés dans la légende : valeur et couleur opaque. */
export function legendeRafales(seuils: Seuils): { kmh: number; css: string }[] {
  return paliers(seuils)
    .slice(1)
    .map(([kmh, [r, g, b]]) => ({ kmh: Math.round(kmh), css: `rgb(${r} ${g} ${b})` }));
}

/** Poids de Catmull-Rom (interpolation bicubique qui passe par les valeurs des mailles). */
function catmullRom(p0: number, p1: number, p2: number, p3: number, x: number): number {
  return (
    p1 + 0.5 * x * (p2 - p0 + x * (2 * p0 - 5 * p1 + 4 * p2 - p3 + x * (3 * (p1 - p2) + p3 - p0)))
  );
}

/** Champ d'une variable à l'instant `t`, à plat (indice `i * largeur + j`). */
function champ(g: MeteoGrille, v: VariableMeteo, t: number): Float32Array {
  const L = g.lons.length;
  const out = new Float32Array(g.lats.length * L);
  for (let i = 0; i < g.lats.length; i++)
    for (let j = 0; j < L; j++) out[i * L + j] = valeur(g, v, t, i, j);
  return out;
}

/**
 * Image RGBA des rafales à l'instant `t`, `finesse` pixels par maille, le nord en haut
 * (ligne 0 = latitude la plus haute), pour un `BitmapLayer`. Entre les centres des mailles, les
 * rafales sont interpolées en bicubique : contours arrondis, sans effet de quadrillage.
 */
export function imageRafales(
  g: MeteoGrille,
  t: number,
  seuils: Seuils,
  finesse = 1,
): ImageDataLike {
  const L = g.lons.length;
  const H = g.lats.length;
  const largeur = L * finesse;
  const hauteur = H * finesse;
  const rafales = champ(g, 'wind_gusts_10m', t);
  const lire = (i: number, j: number) =>
    rafales[Math.max(0, Math.min(H - 1, i)) * L + Math.max(0, Math.min(L - 1, j))] ?? 0;
  const data = new Uint8ClampedArray(largeur * hauteur * 4);
  for (let y = 0; y < hauteur; y++) {
    // Position en mailles : centre du pixel, de la maille du sud (0) à celle du nord (H - 1).
    const gi = (hauteur - 1 - y + 0.5) / finesse - 0.5;
    const i0 = Math.floor(gi);
    const fi = gi - i0;
    for (let x = 0; x < largeur; x++) {
      const gj = (x + 0.5) / finesse - 0.5;
      const j0 = Math.floor(gj);
      const fj = gj - j0;
      const rangs = [-1, 0, 1, 2].map((di) =>
        catmullRom(
          lire(i0 + di, j0 - 1),
          lire(i0 + di, j0),
          lire(i0 + di, j0 + 1),
          lire(i0 + di, j0 + 2),
          fj,
        ),
      );
      const v = catmullRom(rangs[0] ?? 0, rangs[1] ?? 0, rangs[2] ?? 0, rangs[3] ?? 0, fi);
      data.set(couleurRafale(Math.max(0, v), seuils), (y * largeur + x) * 4);
    }
  }
  return { data, width: largeur, height: hauteur };
}

export interface ImageDataLike {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Emprise de l'image : bords extérieurs des mailles `[ouest, sud, est, nord]`. */
export function emprise(g: MeteoGrille): [number, number, number, number] {
  const { dLat, dLon } = pasGrille(g);
  return [
    (g.lons[0] ?? 0) - dLon / 2,
    (g.lats[0] ?? 0) - dLat / 2,
    (g.lons[g.lons.length - 1] ?? 0) + dLon / 2,
    (g.lats[g.lats.length - 1] ?? 0) + dLat / 2,
  ];
}

/* ------------------------------------------------------------------ */
/* Icônes                                                              */
/* ------------------------------------------------------------------ */

export type Icone = 'orage' | 'vent' | 'pluie' | 'nuage' | 'soleil' | 'lune';

/** Du plus au moins marquant : une zone prend l'icône la plus marquante de ses mailles. */
export const PRIORITE_ICONES: Icone[] = ['orage', 'vent', 'pluie', 'nuage', 'soleil', 'lune'];

export function estOrage(g: MeteoGrille, t: number, i: number, j: number, s: Seuils): boolean {
  const code = Math.round(valeur(g, 'weather_code', t, i, j));
  if (s.codes_orage.includes(code)) return true;
  return (
    valeur(g, 'cape', t, i, j) >= s.cape_orage_jkg &&
    valeur(g, 'precipitation', t, i, j) >= s.pluie_orage_mm
  );
}

/** Nuit entre 19 h et 7 h (heure de l'instant). */
function estNuit(instant: string): boolean {
  const h = Number(instant.slice(11, 13));
  return Number.isFinite(h) && (h >= 19 || h < 7);
}

/**
 * Icône d'une maille, selon les mêmes règles que le backend : orage (code WMO 95-99, ou CAPE forte
 * avec pluie), vent violent (rafales au-delà du seuil de vigilance), pluie (≥ 0,5 mm/h ou code de
 * pluie), nuages (codes 2-3, brouillard), sinon soleil ou lune.
 */
export function iconeMaille(g: MeteoGrille, t: number, i: number, j: number, s: Seuils): Icone {
  if (estOrage(g, t, i, j, s)) return 'orage';
  if (valeur(g, 'wind_gusts_10m', t, i, j) >= s.rafales_kmh.vigilance) return 'vent';
  const code = Math.round(valeur(g, 'weather_code', t, i, j));
  if (valeur(g, 'precipitation', t, i, j) >= 0.5 || (code >= 51 && code <= 82)) return 'pluie';
  if (code === 2 || code === 3 || code === 45 || code === 48) return 'nuage';
  return estNuit(g.instants[t] ?? '') ? 'lune' : 'soleil';
}

export interface IconeZone {
  lon: number;
  lat: number;
  icone: Icone;
  rafale: number;
}

/**
 * Une icône par bloc de `bloc` × `bloc` mailles (≈ 30 km pour 3 mailles de 0,1°), placée au
 * centre du bloc, avec l'icône la plus marquante du bloc et sa rafale maximale.
 * `garder(lon, lat)` permet d'écarter les blocs hors de la zone utile.
 */
export function iconesZones(
  g: MeteoGrille,
  t: number,
  s: Seuils,
  bloc = 3,
  garder: (lon: number, lat: number) => boolean = () => true,
): IconeZone[] {
  const out: IconeZone[] = [];
  for (let i0 = 0; i0 < g.lats.length; i0 += bloc) {
    for (let j0 = 0; j0 < g.lons.length; j0 += bloc) {
      let meilleure: Icone = 'lune';
      let rafale = 0;
      let n = 0;
      let sLat = 0;
      let sLon = 0;
      for (let i = i0; i < Math.min(i0 + bloc, g.lats.length); i++) {
        for (let j = j0; j < Math.min(j0 + bloc, g.lons.length); j++) {
          const ic = iconeMaille(g, t, i, j, s);
          if (PRIORITE_ICONES.indexOf(ic) < PRIORITE_ICONES.indexOf(meilleure)) meilleure = ic;
          rafale = Math.max(rafale, valeur(g, 'wind_gusts_10m', t, i, j));
          sLat += g.lats[i] ?? 0;
          sLon += g.lons[j] ?? 0;
          n++;
        }
      }
      if (n === 0) continue;
      const lon = sLon / n;
      const lat = sLat / n;
      if (garder(lon, lat)) out.push({ lon, lat, icone: meilleure, rafale: Math.round(rafale) });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Cellules d'orage (pour la 3D)                                       */
/* ------------------------------------------------------------------ */

export interface CelluleOrage {
  /** Centre pondéré par la pluie (et l'énergie convective). */
  lon: number;
  lat: number;
  /** Rayon équivalent (km) de la surface couverte. */
  rayonKm: number;
  /** 0 à 1 : intensité (pluie et CAPE), pour la hauteur du nuage et la densité de pluie. */
  intensite: number;
  /** Orage avec grêle (codes critiques). */
  grele: boolean;
  rafaleMax: number;
  mailles: number;
  /** Numéro de piste : le même d'une heure à l'autre pour une cellule qui se déplace. */
  piste?: number;
  /** 0 à 1 : apparition ou disparition en fondu entre deux heures (1 par défaut). */
  opacite?: number;
}

/** Surface d'une maille (km²) à la latitude `lat`. */
function surfaceMailleKm2(g: MeteoGrille, lat: number): number {
  const { dLat, dLon } = pasGrille(g);
  return dLat * 111.2 * (dLon * 111.2 * Math.cos((lat * Math.PI) / 180));
}

/**
 * Mailles d'orage regroupées en cellules (composantes connexes, voisinage à 8), comme le suivi
 * des cellules du backend.
 */
export function cellulesOrage(g: MeteoGrille, t: number, s: Seuils): CelluleOrage[] {
  const H = g.lats.length;
  const L = g.lons.length;
  const vu = new Uint8Array(H * L);
  const cellules: CelluleOrage[] = [];
  for (let i = 0; i < H; i++) {
    for (let j = 0; j < L; j++) {
      if (vu[i * L + j] || !estOrage(g, t, i, j, s)) continue;
      const pile: [number, number][] = [[i, j]];
      vu[i * L + j] = 1;
      let poids = 0;
      let sLat = 0;
      let sLon = 0;
      let surface = 0;
      let pluieMax = 0;
      let capeMax = 0;
      let rafaleMax = 0;
      let grele = false;
      let mailles = 0;
      while (pile.length) {
        const [a, b] = pile.pop() as [number, number];
        const lat = g.lats[a] ?? 0;
        const lon = g.lons[b] ?? 0;
        const pluie = valeur(g, 'precipitation', t, a, b);
        const p = 1 + pluie + valeur(g, 'cape', t, a, b) / 500;
        poids += p;
        sLat += lat * p;
        sLon += lon * p;
        surface += surfaceMailleKm2(g, lat);
        pluieMax = Math.max(pluieMax, pluie);
        capeMax = Math.max(capeMax, valeur(g, 'cape', t, a, b));
        rafaleMax = Math.max(rafaleMax, valeur(g, 'wind_gusts_10m', t, a, b));
        grele ||= s.codes_orage_critique.includes(Math.round(valeur(g, 'weather_code', t, a, b)));
        mailles++;
        for (let da = -1; da <= 1; da++) {
          for (let db = -1; db <= 1; db++) {
            const na = a + da;
            const nb = b + db;
            if (na < 0 || nb < 0 || na >= H || nb >= L || vu[na * L + nb]) continue;
            if (!estOrage(g, t, na, nb, s)) continue;
            vu[na * L + nb] = 1;
            pile.push([na, nb]);
          }
        }
      }
      const intensite = Math.min(1, 0.35 + pluieMax / 30 + capeMax / 6000);
      cellules.push({
        lon: sLon / poids,
        lat: sLat / poids,
        rayonKm: Math.sqrt(surface / Math.PI),
        intensite,
        grele,
        rafaleMax: Math.round(rafaleMax),
        mailles,
      });
    }
  }
  return cellules.sort((a, b) => b.mailles - a.mailles);
}

/* ------------------------------------------------------------------ */
/* Suivi des cellules d'orage d'une heure à l'autre                    */
/* ------------------------------------------------------------------ */

/** Déplacement maximal d'une cellule en une heure pour la considérer comme la même. */
const SUIVI_MAX_KM = 60;

function distanceKm(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const dx = (a.lon - b.lon) * 111.2 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dx, (a.lat - b.lat) * 111.2);
}

const pistesEnCache = new WeakMap<MeteoGrille, Map<string, CelluleOrage[][]>>();

/**
 * Cellules d'orage de chaque heure (entière), avec un numéro de piste : une cellule reprend la
 * piste de la cellule la plus proche de l'heure précédente (moins de 60 km), sinon en ouvre une.
 * Calcul fait une fois par grille et par jeu de seuils.
 */
export function pistesOrage(g: MeteoGrille, s: Seuils): CelluleOrage[][] {
  const cle = JSON.stringify(s);
  const parSeuils = pistesEnCache.get(g) ?? new Map<string, CelluleOrage[][]>();
  pistesEnCache.set(g, parSeuils);
  const deja = parSeuils.get(cle);
  if (deja) return deja;
  let prochaine = 1;
  const heures: CelluleOrage[][] = [];
  g.instants.forEach((_, t) => {
    const precedentes = heures[t - 1] ?? [];
    const prises = new Set<number>();
    heures.push(
      cellulesOrage(g, t, s).map((c) => {
        const candidates = precedentes
          .filter((p) => !prises.has(p.piste ?? 0))
          .map((p) => ({ p, d: distanceKm(p, c) }))
          .filter(({ d }) => d <= SUIVI_MAX_KM)
          .sort((x, y) => x.d - y.d);
        const piste = candidates[0]?.p.piste ?? prochaine++;
        prises.add(piste);
        return { ...c, piste };
      }),
    );
  });
  parSeuils.set(cle, heures);
  return heures;
}

/**
 * Cellules d'orage à l'instant `t` (heures, éventuellement fractionnaire) : une cellule présente
 * aux deux heures encadrantes glisse de l'une à l'autre ; une cellule qui naît ou disparaît
 * apparaît ou s'efface en fondu (`opacite`).
 */
export function cellulesInterpolees(g: MeteoGrille, t: number, s: Seuils): CelluleOrage[] {
  const heures = pistesOrage(g, s);
  if (heures.length === 0) return [];
  const t0 = Math.max(0, Math.min(heures.length - 1, Math.floor(t)));
  const t1 = Math.min(heures.length - 1, t0 + 1);
  const f = Math.max(0, Math.min(1, t - t0));
  const avant = heures[t0] ?? [];
  if (f === 0 || t0 === t1) return avant.map((c) => ({ ...c, opacite: 1 }));
  const apres = heures[t1] ?? [];
  const suivante = new Map(apres.map((c) => [c.piste, c]));
  const melange = (a: number, b: number) => a + (b - a) * f;
  const out: CelluleOrage[] = [];
  for (const a of avant) {
    const b = suivante.get(a.piste);
    if (b) {
      suivante.delete(a.piste);
      out.push({
        ...a,
        lon: melange(a.lon, b.lon),
        lat: melange(a.lat, b.lat),
        rayonKm: melange(a.rayonKm, b.rayonKm),
        intensite: melange(a.intensite, b.intensite),
        rafaleMax: Math.round(melange(a.rafaleMax, b.rafaleMax)),
        grele: f < 0.5 ? a.grele : b.grele,
        opacite: 1,
      });
    } else {
      out.push({ ...a, opacite: 1 - f }); // se dissipe
    }
  }
  for (const b of suivante.values()) out.push({ ...b, opacite: f }); // se forme
  return out;
}

/* ------------------------------------------------------------------ */
/* Vent en un point (pour les particules)                              */
/* ------------------------------------------------------------------ */

export interface VentPoint {
  /** Composantes du déplacement de l'air (km/h) : vers l'est, vers le nord. */
  u: number;
  v: number;
  vitesse: number;
  rafale: number;
}

/** Interpolation bilinéaire d'une variable ; `null` hors de la grille. */
function interpoler(
  g: MeteoGrille,
  v: VariableMeteo,
  t: number,
  lon: number,
  lat: number,
): number | null {
  const { dLat, dLon } = pasGrille(g);
  const fi = (lat - (g.lats[0] ?? 0)) / dLat;
  const fj = (lon - (g.lons[0] ?? 0)) / dLon;
  if (fi < 0 || fj < 0 || fi > g.lats.length - 1 || fj > g.lons.length - 1) return null;
  const i = Math.min(Math.floor(fi), g.lats.length - 2);
  const j = Math.min(Math.floor(fj), g.lons.length - 2);
  const a = fi - Math.max(i, 0);
  const b = fj - Math.max(j, 0);
  const i0 = Math.max(i, 0);
  const j0 = Math.max(j, 0);
  const i1 = Math.min(i0 + 1, g.lats.length - 1);
  const j1 = Math.min(j0 + 1, g.lons.length - 1);
  return (
    valeur(g, v, t, i0, j0) * (1 - a) * (1 - b) +
    valeur(g, v, t, i0, j1) * (1 - a) * b +
    valeur(g, v, t, i1, j0) * a * (1 - b) +
    valeur(g, v, t, i1, j1) * a * b
  );
}

/**
 * Vent au point (lon, lat). La direction météo est celle d'où vient le vent (220° = du
 * sud-ouest) : l'air se déplace dans la direction opposée. La direction est prise à la maille la
 * plus proche (une moyenne d'angles autour de 0°/360° serait fausse).
 */
export function ventEn(g: MeteoGrille, t: number, lon: number, lat: number): VentPoint | null {
  const vitesse = interpoler(g, 'wind_speed_10m', t, lon, lat);
  if (vitesse === null) return null;
  const rafale = interpoler(g, 'wind_gusts_10m', t, lon, lat) ?? vitesse;
  const { dLat, dLon } = pasGrille(g);
  const i = Math.round((lat - (g.lats[0] ?? 0)) / dLat);
  const j = Math.round((lon - (g.lons[0] ?? 0)) / dLon);
  const provenance = (valeur(g, 'wind_direction_10m', t, i, j) * Math.PI) / 180;
  // Vers où va l'air : provenance + 180° ; 0° = nord, 90° = est.
  const u = -Math.sin(provenance) * vitesse;
  const v = -Math.cos(provenance) * vitesse;
  return { u, v, vitesse, rafale };
}

/* ------------------------------------------------------------------ */
/* Manches à air (2D)                                                  */
/* ------------------------------------------------------------------ */

export interface Manche {
  lon: number;
  lat: number;
  /** Angle de l'icône (degrés, sens trigonométrique, 0 = vers l'est) : sens où va le vent. */
  angle: number;
  /** Bandes tendues par le vent, de 0 (pend) à 5 (à l'horizontale, au seuil de vigilance). */
  bandes: number;
  rafale: number;
}

/**
 * Manches à air aux points donnés, à l'instant `t`. Comme sur un aérodrome, chaque bande tendue
 * correspond à un palier de vent : les 5 bandes sont tendues à partir du seuil de vigilance.
 */
export function manches(
  g: MeteoGrille,
  t: number,
  s: Seuils,
  points: readonly [number, number][],
): Manche[] {
  return points.flatMap(([lon, lat]) => {
    const vent = ventEn(g, t, lon, lat);
    if (!vent) return [];
    const bandes = Math.max(
      0,
      Math.min(5, Math.round((vent.rafale / s.rafales_kmh.vigilance) * 5)),
    );
    const angle = (Math.atan2(vent.v, vent.u) * 180) / Math.PI;
    return [{ lon, lat, angle, bandes, rafale: Math.round(vent.rafale) }];
  });
}
