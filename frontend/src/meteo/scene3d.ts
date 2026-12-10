/**
 * Géométrie de la scène météo en 3D, calculée à partir des cellules d'orage et du champ de vent.
 * Fonctions pures (le temps est passé en argument), testées :
 *  - nuage d'orage : un nuage simple fait de « bouffées » (sprites ronds et flous, toujours face à
 *    la caméra) réparties dans un dôme aplati : base sombre et plate, sommet clair et arrondi ;
 *  - pluie : traits fins et courts qui tombent sous le nuage et s'effacent avant le sol ;
 *  - éclairs : un éclair part d'un point tiré au hasard dans le nuage et descend au sol ;
 *    pendant le flash, il éclaire le nuage autour de son point de départ, un halo de lumière
 *    entoure le nuage et le sol s'illumine à l'impact ;
 *  - vent : de fines lignes grises animées, là où il souffle (rafales au-delà d'un seuil) ; chaque
 *    ligne est la trace d'une particule portée par le vent, qui s'estompe derrière elle.
 *
 * Unités : longitudes et latitudes en degrés, altitudes en mètres d'affichage (déjà multipliées
 * par l'exagération du relief, comme le réseau).
 */
import type { Rgba } from '../utils/color';
import type { MeteoGrille } from '../types/api';
import { type CelluleOrage, pasGrille, type Seuils, valeur } from './grille';

export type Point3 = [number, number, number];

/** Générateur pseudo-aléatoire déterministe (mulberry32) : même graine, même scène. */
export function aleatoire(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KM_PAR_DEG_LAT = 111.2;

/** Décale un point de (est, nord) kilomètres. */
export function decaler(lon: number, lat: number, estKm: number, nordKm: number): [number, number] {
  return [
    lon + estKm / (KM_PAR_DEG_LAT * Math.cos((lat * Math.PI) / 180)),
    lat + nordKm / KM_PAR_DEG_LAT,
  ];
}

/** Graine propre à une cellule : son numéro de piste (stable quand elle se déplace), sinon sa position. */
function graineCellule(c: CelluleOrage): number {
  return c.piste !== undefined
    ? c.piste * 7919 + 17
    : Math.round(c.lon * 1000) * 7919 + Math.round(c.lat * 1000);
}

/** Rayon horizontal du nuage (km). */
export function rayonNuageKm(c: CelluleOrage): number {
  return Math.max(6, c.rayonKm * 1.2);
}

/** Altitudes du nuage (m d'affichage) : base au-dessus des reliefs, épaisseur selon l'intensité. */
export function altitudesNuage(
  c: CelluleOrage,
  exageration: number,
): { base: number; sommet: number } {
  // Assez haut pour laisser voir dessous la pluie, le relief et les panneaux de danger.
  const base = 1800 * exageration + 2200;
  // Nuage peu épais : 1 à 2 km selon l'intensité.
  return { base, sommet: base + 1000 + 1000 * c.intensite };
}

function melanger(a: Rgba, b: Rgba, f: number): Rgba {
  return a.map((x, n) => Math.round(x + ((b[n] ?? x) - x) * f)) as Rgba;
}

/* ------------------------------------------------------------------ */
/* Nuage                                                               */
/* ------------------------------------------------------------------ */

export interface Bouffee {
  position: Point3;
  /** Diamètre du sprite (m). */
  tailleM: number;
  couleur: Rgba;
}

const GRIS_BASE: Rgba = [58, 64, 78, 205];
const GRIS_SOMMET: Rgba = [176, 184, 198, 180];
/** Lumière d'un éclair : blanc légèrement bleuté. */
export const LUMIERE_ECLAIR: Rgba = [236, 240, 255, 255];

/**
 * Nuage simple : des bouffées réparties dans un dôme aplati (base plate, sommet arrondi).
 * Les bouffées du bas, à l'ombre, sont sombres ; celles du haut, éclairées, sont claires.
 * Triées du bas vers le haut pour que le dessus clair recouvre le dessous sombre.
 */
export function nuage(c: CelluleOrage, exageration: number): Bouffee[] {
  const rng = aleatoire(graineCellule(c));
  const opacite = c.opacite ?? 1;
  const { base, sommet } = altitudesNuage(c, exageration);
  const R = rayonNuageKm(c);
  const H = sommet - base;
  const n = Math.round(150 + 170 * Math.min(1, R / 20));
  const bouffees: Bouffee[] = [];
  for (let k = 0; k < n; k++) {
    const a = rng() * 2 * Math.PI;
    const r = R * Math.sqrt(rng()) * 0.85;
    // Dôme : plus épais au centre qu'au bord.
    const dome = Math.sqrt(Math.max(0, 1 - (r / R) ** 2));
    const h = rng() * dome;
    const [lon, lat] = decaler(c.lon, c.lat, r * Math.cos(a), r * Math.sin(a));
    // Bouffées petites devant le rayon : le nuage reste une nappe plutôt qu'une boule.
    const taille = (R * (0.16 + 0.14 * rng()) + (1 - r / R) * R * 0.08) * 1000;
    // Ombre en bas, lumière en haut, avec un peu de variation.
    const ombre = Math.min(1, Math.max(0, h * 1.1 + (rng() - 0.5) * 0.2));
    const couleur = melanger(GRIS_BASE, GRIS_SOMMET, ombre);
    couleur[3] = Math.round(couleur[3] * opacite); // fondu à la formation et à la dissipation
    bouffees.push({ position: [lon, lat, base + h * H], tailleM: taille, couleur });
  }
  return bouffees.sort((x, y) => x.position[2] - y.position[2]);
}

/** Distance approximative (km) entre deux points 3D (altitudes en m). */
function distance3dKm(a: Point3, b: Point3): number {
  const dx = (a[0] - b[0]) * KM_PAR_DEG_LAT * Math.cos((a[1] * Math.PI) / 180);
  const dy = (a[1] - b[1]) * KM_PAR_DEG_LAT;
  const dz = (a[2] - b[2]) / 1000;
  return Math.hypot(dx, dy, dz);
}

/**
 * Couleur d'une bouffée pendant un éclair : la lumière part du point de départ de l'éclair et
 * décroît avec la distance (sur environ un rayon de nuage).
 */
export function eclairerBouffee(b: Bouffee, e: Eclair | null, rayonKm: number): Rgba {
  if (!e || e.intensite <= 0) return b.couleur;
  const d = distance3dKm(b.position, e.origine);
  const f = e.intensite * Math.exp(-((d / (rayonKm * 0.8)) ** 2));
  return melanger(b.couleur, LUMIERE_ECLAIR, Math.min(1, f));
}

/* ------------------------------------------------------------------ */
/* Pluie                                                               */
/* ------------------------------------------------------------------ */

export interface Goutte {
  source: Point3;
  cible: Point3;
  /** 0 à 1 : la goutte s'efface en tombant. */
  opacite: number;
}

const DUREE_CHUTE_S = 0.9;
/** Part de la hauteur sous le nuage que parcourt une goutte avant de s'effacer. */
const CHUTE_RELATIVE = 0.45;

/**
 * Gouttes à l'instant `temps` (s) : chacune part de la base du nuage, tombe sur une partie de la
 * hauteur en s'effaçant, puis repart du haut (en boucle). Traits courts et fins.
 */
export function pluie(
  c: CelluleOrage,
  exageration: number,
  vent: { u: number; v: number },
  temps: number,
): Goutte[] {
  const rng = aleatoire(graineCellule(c) * 31 + 5);
  const { base } = altitudesNuage(c, exageration);
  const n = Math.round((140 + 260 * c.intensite) * (c.opacite ?? 1));
  const R = rayonNuageKm(c) * 0.75;
  const chute = base * CHUTE_RELATIVE;
  const longueur = 120 * exageration + 120;
  // Inclinaison : l'air pousse la goutte d'environ 1 km sur toute la chute par 50 km/h.
  const pente = { est: vent.u / 50, nord: vent.v / 50 };
  const gouttes: Goutte[] = [];
  for (let k = 0; k < n; k++) {
    const a = rng() * 2 * Math.PI;
    const r = R * Math.sqrt(rng());
    const phase = rng();
    const f = (temps / DUREE_CHUTE_S + phase) % 1; // 0 sous le nuage, 1 effacée
    const z = base - chute * f;
    const [lon, lat] = decaler(
      c.lon,
      c.lat,
      r * Math.cos(a) + pente.est * f * CHUTE_RELATIVE,
      r * Math.sin(a) + pente.nord * f * CHUTE_RELATIVE,
    );
    const [lon2, lat2] = decaler(
      lon,
      lat,
      (pente.est * longueur) / base,
      (pente.nord * longueur) / base,
    );
    gouttes.push({
      source: [lon, lat, z],
      cible: [lon2, lat2, z - longueur],
      opacite: f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85,
    });
  }
  return gouttes;
}

/* ------------------------------------------------------------------ */
/* Éclairs                                                             */
/* ------------------------------------------------------------------ */

export interface Eclair {
  /** Point de départ, tiré au hasard dans le nuage : c'est de là que part la lumière. */
  origine: Point3;
  /** Point d'impact au sol. */
  impact: Point3;
  /** Tronc principal puis ramifications. */
  chemins: Point3[][];
  /** 0 à 1 : intensité du flash (scintille puis s'éteint). */
  intensite: number;
}

const DUREE_FLASH = 0.22; // fraction de la période

function zigzag(
  depart: Point3,
  arrivee: Point3,
  segments: number,
  ecartKm: number,
  rng: () => number,
): Point3[] {
  const chemin: Point3[] = [depart];
  for (let s = 1; s < segments; s++) {
    const f = s / segments;
    const [lon, lat] = decaler(
      depart[0] + (arrivee[0] - depart[0]) * f,
      depart[1] + (arrivee[1] - depart[1]) * f,
      (rng() - 0.5) * 2 * ecartKm,
      (rng() - 0.5) * 2 * ecartKm,
    );
    chemin.push([lon, lat, depart[2] + (arrivee[2] - depart[2]) * f]);
  }
  chemin.push(arrivee);
  return chemin;
}

/**
 * Éclair de la cellule à l'instant `temps` (s), ou `null` entre deux flashs. La période est
 * propre à chaque cellule, plus courte pour un orage intense ; chaque flash part d'un point
 * différent du nuage.
 */
export function eclair(c: CelluleOrage, exageration: number, temps: number): Eclair | null {
  if ((c.opacite ?? 1) < 0.6) return null; // pas d'éclair dans un orage naissant ou finissant
  const graine = graineCellule(c) * 104729 + 3;
  const periode = 2.4 - 1.2 * c.intensite + aleatoire(graine)() * 0.8;
  const cycle = temps / periode + aleatoire(graine + 1)();
  const f = cycle % 1;
  if (f > DUREE_FLASH) return null;
  const rng = aleatoire(graine + Math.floor(cycle) * 977);
  const { base, sommet } = altitudesNuage(c, exageration);
  const R = rayonNuageKm(c);
  // Départ : n'importe où dans le nuage.
  const a = rng() * 2 * Math.PI;
  const r = R * 0.75 * Math.sqrt(rng());
  const [lo, la] = decaler(c.lon, c.lat, r * Math.cos(a), r * Math.sin(a));
  const origine: Point3 = [lo, la, base + (sommet - base) * (0.2 + 0.5 * rng())];
  // Impact : sous le nuage, un peu décalé.
  const [li, lai] = decaler(lo, la, (rng() - 0.5) * 6, (rng() - 0.5) * 6);
  const impact: Point3 = [li, lai, 0];
  const tronc = zigzag(origine, impact, 12, 1.2, rng);
  const chemins = [tronc];
  // Deux ramifications qui partent du tronc et s'éteignent dans l'air.
  for (let b = 0; b < 2; b++) {
    const depart = tronc[2 + Math.floor(rng() * 5)] as Point3;
    const [lb, lab] = decaler(depart[0], depart[1], (rng() - 0.5) * 10, (rng() - 0.5) * 10);
    chemins.push(zigzag(depart, [lb, lab, depart[2] * (0.35 + 0.3 * rng())], 5, 0.8, rng));
  }
  // Scintillement : un premier coup, un creux, un second coup qui s'éteint.
  const x = f / DUREE_FLASH;
  const intensite = x < 0.3 ? 1 : x < 0.45 ? 0.25 : 0.9 * (1 - (x - 0.45) / 0.55);
  return { origine, impact, chemins, intensite };
}

/* ------------------------------------------------------------------ */
/* Vent : filets animés                                                */
/* ------------------------------------------------------------------ */

/** Un filet de vent : une particule portée par le vent, dont la trace récente dessine une ligne. */
export interface Filet {
  lon: number;
  lat: number;
  /** Hauteur au-dessus du sol (m réels) et altitude d'affichage (m). */
  hauteur: number;
  z: number;
  age: number;
  vie: number;
  rafale: number;
  /** Faux pour un filet en attente : il n'y a de vent nulle part. */
  visible: boolean;
  /** Trace récente et instants de passage (s) : la ligne s'estompe vers sa queue. */
  trace: Point3[];
  instants: number[];
}

/** Tire un point où le vent souffle ; `null` s'il ne souffle nulle part. */
export type TirerPoint = (rng: () => number) => [number, number] | null;
/** Altitude du sol (m réels, avant exagération). */
export type Sol = (lon: number, lat: number) => number;

/** Distance parcourue à l'écran : 100 km/h font 5 km par seconde d'animation. */
const KM_PAR_S_PAR_KMH = 0.05;
/** Durée de trace gardée (s), un peu plus longue que la traînée affichée. */
export const DUREE_TRACE_S = 1.6;
/** Hauteur des filets au-dessus du sol (m réels). */
const HAUTEUR_MIN_M = 60;
const HAUTEUR_MAX_M = 500;
/** Poids moyen par maille (rafale / vigilance, au carré) pour lequel tous les filets partent. */
const DENSITE_PLEINE = 0.15;
/** Écart latéral aléatoire, en part du déplacement : les lignes restent lisses. */
const ONDULATION = 0.06;

/**
 * Tirage des points de départ des filets : seulement dans les mailles où les rafales dépassent
 * `seuil`, d'autant plus souvent qu'elles sont fortes. Ailleurs, il n'y a pas de vent : pas de
 * filet.
 */
export function tirageVent(
  g: MeteoGrille,
  t: number,
  seuil: number,
  vigilance: number,
): TirerPoint {
  const { dLat, dLon } = pasGrille(g);
  const mailles: [number, number][] = [];
  const cumul: number[] = [];
  let total = 0;
  g.lats.forEach((lat, i) =>
    g.lons.forEach((lon, j) => {
      const r = valeur(g, 'wind_gusts_10m', t, i, j);
      if (r < seuil) return;
      total += (r / vigilance) ** 2;
      cumul.push(total);
      mailles.push([lon, lat]);
    }),
  );
  if (mailles.length === 0) return () => null;
  // Densité constante : une petite zone ventée n'attire pas tous les filets. Elle n'est remplie
  // qu'à proportion de son étendue (et de la force du vent).
  const densite = Math.min(1, total / (g.lats.length * g.lons.length * DENSITE_PLEINE));
  return (rng) => {
    if (rng() > densite) return null;
    const x = rng() * total;
    let bas = 0;
    let haut = cumul.length - 1;
    while (bas < haut) {
      const m = (bas + haut) >> 1;
      if ((cumul[m] ?? 0) < x) bas = m + 1;
      else haut = m;
    }
    const [lon, lat] = mailles[bas] as [number, number];
    // Autour du nœud, sans sortir de la grille (le vent n'y est pas connu).
    return [
      borner(lon + (rng() - 0.5) * dLon, g.lons[0] ?? lon, g.lons[g.lons.length - 1] ?? lon),
      borner(lat + (rng() - 0.5) * dLat, g.lats[0] ?? lat, g.lats[g.lats.length - 1] ?? lat),
    ];
  };
}

function borner(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}

function altitudeFilet(sol: Sol, lon: number, lat: number, hauteur: number, exag: number): number {
  return (Math.max(0, sol(lon, lat)) + hauteur) * exag;
}

/** Départ d'un filet, en un point où le vent souffle. */
function naitre(
  tirer: TirerPoint,
  sol: Sol,
  exageration: number,
  rng: () => number,
  temps: number,
): Filet {
  const point = tirer(rng);
  const vie = 1.5 + 2.5 * rng();
  const vide = { age: 0, vie, rafale: 0, trace: [], instants: [] };
  if (!point) {
    // Pas de vent : le filet attend, invisible, et retentera sa chance à la fin de sa « vie ».
    return { ...vide, lon: 0, lat: 0, hauteur: 0, z: 0, visible: false };
  }
  const [lon, lat] = point;
  const hauteur = HAUTEUR_MIN_M + (HAUTEUR_MAX_M - HAUTEUR_MIN_M) * rng();
  const z = altitudeFilet(sol, lon, lat, hauteur, exageration);
  return {
    ...vide,
    lon,
    lat,
    hauteur,
    z,
    visible: true,
    trace: [[lon, lat, z]],
    instants: [temps],
  };
}

export function creerFilets(
  n: number,
  tirer: TirerPoint,
  sol: Sol,
  exageration: number,
  rng: () => number,
  temps = 0,
): Filet[] {
  return Array.from({ length: n }, () => {
    const f = naitre(tirer, sol, exageration, rng, temps);
    f.age = f.vie * rng(); // âges étalés : pas de renouvellement en bloc
    return f;
  });
}

/**
 * Fait avancer les filets de `dt` secondes dans le vent (modifie le tableau), jusqu'à l'instant
 * `temps` : transport par le vent en suivant le relief, avec une légère ondulation. Un filet qui
 * arrive là où le vent tombe sous `seuil` s'efface vite ; un filet sorti de la grille ou en fin de
 * vie repart ailleurs, là où le vent souffle.
 */
export function avancerFilets(
  filets: Filet[],
  vent: (
    lon: number,
    lat: number,
  ) => { u: number; v: number; vitesse: number; rafale: number } | null,
  dt: number,
  temps: number,
  tirer: TirerPoint,
  sol: Sol,
  exageration: number,
  rng: () => number,
  seuil: number,
): void {
  for (let k = 0; k < filets.length; k++) {
    const f = filets[k] as Filet;
    f.age += dt;
    const w = f.visible ? vent(f.lon, f.lat) : null;
    if (!w || f.age > f.vie) {
      if (f.visible || f.age > f.vie) filets[k] = naitre(tirer, sol, exageration, rng, temps);
      continue;
    }
    // Plus de vent ici : la ligne s'efface en 0,4 s.
    if (w.rafale < seuil) f.vie = Math.min(f.vie, f.age + 0.4);
    const facteur = w.vitesse > 0 ? w.rafale / w.vitesse : 1;
    const est = w.u * facteur * KM_PAR_S_PAR_KMH * dt;
    const nord = w.v * facteur * KM_PAR_S_PAR_KMH * dt;
    const ecart = Math.hypot(est, nord) * ONDULATION;
    const [lon, lat] = decaler(
      f.lon,
      f.lat,
      est + (rng() - 0.5) * 2 * ecart,
      nord + (rng() - 0.5) * 2 * ecart,
    );
    f.lon = lon;
    f.lat = lat;
    f.z = altitudeFilet(sol, lon, lat, f.hauteur, exageration);
    f.rafale = w.rafale;
    f.trace.push([lon, lat, f.z]);
    f.instants.push(temps);
    while ((f.instants[0] ?? temps) < temps - DUREE_TRACE_S) {
      f.trace.shift();
      f.instants.shift();
    }
  }
}

/**
 * Couleur d'un filet : gris clair, un peu plus marqué quand le vent forcit ; apparition et
 * disparition en fondu.
 */
export function couleurFilet(f: Filet, s: Seuils): Rgba {
  const fondu = Math.min(1, f.age / 0.4, Math.max(0, (f.vie - f.age) / 0.4));
  const force = Math.min(1, f.rafale / s.rafales_kmh.critique);
  return [214, 218, 225, Math.round((150 + 100 * force) * fondu)];
}

/** Largeur d'un filet (px) : fine, à peine plus épaisse par vent fort. */
export function largeurFilet(f: Filet, s: Seuils): number {
  return 1.1 + 0.9 * Math.min(1, f.rafale / s.rafales_kmh.critique);
}
