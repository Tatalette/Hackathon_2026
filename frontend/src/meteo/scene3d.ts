/**
 * Géométrie de la scène météo en 3D, calculée à partir des cellules d'orage et du champ de vent.
 * Fonctions pures (le temps est passé en argument), testées :
 *  - nuage d'orage : un nuage simple fait de « bouffées » (sprites ronds et flous, toujours face à
 *    la caméra) réparties dans un dôme aplati : base sombre et plate, sommet clair et arrondi ;
 *  - pluie : traits qui tombent de la base du nuage jusqu'au sol, inclinés par le vent ;
 *  - éclairs : un éclair part d'un point tiré au hasard dans le nuage et descend au sol ;
 *    pendant le flash, il éclaire le nuage autour de son point de départ, un halo de lumière
 *    entoure le nuage et le sol s'illumine à l'impact ;
 *  - vent : manches à air rouge et blanc, orientées dans le sens du vent, qui pendent par vent
 *    faible et se tendent à l'horizontale par vent fort.
 *
 * Unités : longitudes et latitudes en degrés, altitudes en mètres d'affichage (déjà multipliées
 * par l'exagération du relief, comme le réseau).
 */
import type { Rgba } from '../utils/color';
import type { CelluleOrage, Seuils } from './grille';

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
  const base = 1500 * exageration + 1500;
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

const GRIS_BASE: Rgba = [58, 64, 78, 150];
const GRIS_SOMMET: Rgba = [176, 184, 198, 120];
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
  const n = Math.round((350 + 650 * c.intensite) * (c.opacite ?? 1));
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
/* Vent : poussière                                                    */
/* ------------------------------------------------------------------ */

/** Un grain de poussière soulevé par le vent. */
export interface Poussiere {
  lon: number;
  lat: number;
  /** Altitude (m d'affichage). */
  z: number;
  age: number;
  vie: number;
  rafale: number;
  /** Positions récentes, pour une courte traînée. */
  traine: Point3[];
}

export type Emprise = [number, number, number, number]; // ouest, sud, est, nord

/** Distance parcourue à l'écran : 100 km/h font 5 km par seconde d'animation. */
const KM_PAR_S_PAR_KMH = 0.05;
const LONGUEUR_TRAINE = 6;

/**
 * Naissance d'un grain : tiré au hasard sur l'emprise, gardé d'autant plus volontiers que les
 * rafales sont fortes à cet endroit (`rafaleEn`) : la poussière se concentre là où le vent souffle.
 */
function naitre(
  e: Emprise,
  exageration: number,
  rng: () => number,
  rafaleEn: (lon: number, lat: number) => number,
  vigilance: number,
): Poussiere {
  let lon = 0;
  let lat = 0;
  for (let essai = 0; essai < 6; essai++) {
    lon = e[0] + (e[2] - e[0]) * rng();
    lat = e[1] + (e[3] - e[1]) * rng();
    const poids = Math.min(1, 0.12 + (rafaleEn(lon, lat) / vigilance) ** 2);
    if (rng() < poids) break;
  }
  const z = (150 + 900 * rng()) * exageration + 100;
  return { lon, lat, z, age: 0, vie: 1.2 + 2.3 * rng(), rafale: 0, traine: [[lon, lat, z]] };
}

export function creerPoussieres(
  n: number,
  e: Emprise,
  exageration: number,
  rng: () => number,
  rafaleEn: (lon: number, lat: number) => number,
  vigilance: number,
): Poussiere[] {
  return Array.from({ length: n }, () => {
    const p = naitre(e, exageration, rng, rafaleEn, vigilance);
    p.age = p.vie * rng(); // âges étalés : pas de renouvellement en bloc
    return p;
  });
}

/**
 * Fait avancer la poussière de `dt` secondes dans le vent (modifie le tableau) : transport par le
 * vent, plus un peu de turbulence (les grains tourbillonnent). Un grain sorti de la grille ou en
 * fin de vie renaît ailleurs.
 */
export function avancerPoussieres(
  grains: Poussiere[],
  vent: (
    lon: number,
    lat: number,
  ) => { u: number; v: number; vitesse: number; rafale: number } | null,
  dt: number,
  e: Emprise,
  exageration: number,
  rng: () => number,
  vigilance: number,
): void {
  const rafaleEn = (lon: number, lat: number) => vent(lon, lat)?.rafale ?? 0;
  for (let k = 0; k < grains.length; k++) {
    const p = grains[k] as Poussiere;
    p.age += dt;
    const w = vent(p.lon, p.lat);
    if (!w || p.age > p.vie) {
      grains[k] = naitre(e, exageration, rng, rafaleEn, vigilance);
      continue;
    }
    const facteur = w.vitesse > 0 ? w.rafale / w.vitesse : 1;
    const est = w.u * facteur * KM_PAR_S_PAR_KMH * dt;
    const nord = w.v * facteur * KM_PAR_S_PAR_KMH * dt;
    // Turbulence : un écart aléatoire d'un tiers du déplacement, dans toutes les directions.
    const remous = Math.hypot(est, nord) * 0.35;
    const [lon, lat] = decaler(
      p.lon,
      p.lat,
      est + (rng() - 0.5) * 2 * remous,
      nord + (rng() - 0.5) * 2 * remous,
    );
    p.lon = lon;
    p.lat = lat;
    p.z += (rng() - 0.45) * 60 * exageration * dt * 10; // les grains montent et retombent
    p.rafale = w.rafale;
    p.traine.push([lon, lat, p.z]);
    if (p.traine.length > LONGUEUR_TRAINE) p.traine.shift();
  }
}

/**
 * Couleur d'un grain : poussière claire par vent faible, plus dense et ocre au-delà de la
 * vigilance, brun-rouge au-delà du seuil critique ; apparition et disparition en fondu.
 */
export function couleurPoussiere(p: Poussiere, s: Seuils): Rgba {
  const { vigilance, critique } = s.rafales_kmh;
  const fondu = Math.min(1, p.age / 0.4, Math.max(0, (p.vie - p.age) / 0.4));
  if (p.rafale >= critique) return [214, 120, 70, Math.round(230 * fondu)];
  if (p.rafale >= vigilance) return [226, 186, 120, Math.round(205 * fondu)];
  const a = 70 + Math.min(1, p.rafale / vigilance) * 90;
  return [236, 228, 210, Math.round(a * fondu)];
}

/** Taille d'un grain (px) : plus le vent est fort, plus la poussière est grosse. */
export function taillePoussiere(p: Poussiere, s: Seuils): number {
  return 1.2 + 2 * Math.min(1, p.rafale / s.rafales_kmh.critique);
}
