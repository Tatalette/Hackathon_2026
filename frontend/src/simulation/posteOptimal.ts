/**
 * Meilleur emplacement d'un nouveau poste, au sens du coût : celui qui met à l'abri des postes
 * fragiles (coupés par la perte d'une seule ligne) pour le moins d'euros par poste sécurisé.
 *
 * Le poste est relié à deux ou trois postes existants. Son coût est celui de ses lignes
 * aériennes (hypothèses du backend, `cout_lignes`) ; le bâtiment du poste n'est pas chiffré.
 * Fonctions pures.
 */
import type { CoutLignesReponse } from '../types/api';
import { sontRelies, type SimNetwork, type SimPoste } from './model';

export type Hypotheses = CoutLignesReponse['hypotheses'];
export type EstTerre = (lon: number, lat: number) => boolean;

export interface Emplacement {
  lon: number;
  lat: number;
  /** Postes existants à relier au nouveau. */
  voisins: string[];
  /** Postes fragiles mis à l'abri. */
  securises: string[];
  coutEur: number;
  /** Ligne directe qui protège au moins les mêmes postes pour moins cher, s'il y en a une. */
  ligneDirecte: { posteA: string; posteB: string; coutEur: number } | null;
}

/** Identifiant provisoire du nouveau poste dans les calculs. */
const NOUVEAU = '__nouveau__';
const SOURCE = '__source__';
/** Pas de la grille d'emplacements essayés (degrés, ≈ 2 km). */
const PAS_DEG = 0.02;
/** Distance minimale à un poste existant (km) : sinon le « meilleur » endroit serait sur l'un d'eux. */
const ECART_MIN_KM = 3;
/** Rayon de recherche autour d'une commune demandée (km). */
export const RAYON_COMMUNE_KM = 15;
/** Part maximale d'une ligne aérienne au-dessus de la mer. */
const MER_MAX = 0.2;
const POINTS_TRACE = 12;
const RAYON_TERRE_KM = 6371;

type Lien = readonly [string, string];
type Point = { lon: number; lat: number };

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * RAYON_TERRE_KM * Math.asin(Math.sqrt(h));
}

/**
 * Postes non alimentés, ou qui le seraient après la perte d'une seule ligne (même règle que
 * `statutsPostes`, en un seul parcours : recherche des ponts du graphe).
 */
export function postesFragiles(
  postes: readonly Pick<SimPoste, 'id' | 'is_source'>[],
  liens: readonly Lien[],
): Set<string> {
  const voisins = new Map<string, [string, number][]>([[SOURCE, []]]);
  for (const p of postes) voisins.set(p.id, []);
  let n = 0;
  const lier = (a: string, b: string) => {
    voisins.get(a)?.push([b, n]);
    voisins.get(b)?.push([a, n]);
    n++;
  };
  for (const [a, b] of liens) lier(a, b);
  // Une source est toujours alimentée : son lien à la racine, doublé, n'est jamais un pont.
  for (const p of postes) {
    if (!p.is_source) continue;
    lier(SOURCE, p.id);
    lier(SOURCE, p.id);
  }
  const ordre = new Map<string, number>();
  const bas = new Map<string, number>();
  const ponts = new Set<string>(); // sommets atteints par un pont
  const enfants = new Map<string, string[]>();
  const visiter = (u: string, arete: number) => {
    const o = ordre.size;
    ordre.set(u, o);
    let b = o;
    const fils: string[] = [];
    for (const [v, k] of voisins.get(u) ?? []) {
      if (k === arete) continue;
      const vu = ordre.get(v);
      if (vu !== undefined) {
        b = Math.min(b, vu);
        continue;
      }
      fils.push(v);
      visiter(v, k);
      const bv = bas.get(v) ?? o;
      if (bv > o) ponts.add(v);
      b = Math.min(b, bv);
    }
    bas.set(u, b);
    enfants.set(u, fils);
  };
  visiter(SOURCE, -1);
  const fragiles = new Set(postes.filter((p) => !ordre.has(p.id)).map((p) => p.id));
  const marquer = (u: string, sousPont: boolean) => {
    const f = sousPont || ponts.has(u);
    if (f) fragiles.add(u);
    for (const v of enfants.get(u) ?? []) marquer(v, f);
  };
  marquer(SOURCE, false);
  return fragiles;
}

/** Liens du réseau simulé, sans les lignes forcées hors service. */
const liensDe = (sim: SimNetwork): Lien[] =>
  sim.lignes.filter((l) => l.horsService !== true).map((l) => [l.posteA, l.posteB]);

function surTerre(a: Point, b: Point, estTerre: EstTerre): boolean {
  let mer = 0;
  for (let i = 1; i < POINTS_TRACE; i++) {
    const t = i / POINTS_TRACE;
    if (!estTerre(a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t)) mer++;
  }
  return mer / (POINTS_TRACE - 1) <= MER_MAX;
}

/** Ensembles de 2 ou 3 postes dont au moins un est fragile. */
function* choixVoisins(ids: string[], fragiles: Set<string>): Generator<number[]> {
  const fragile = ids.map((id) => fragiles.has(id));
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const ij = fragile[i] || fragile[j];
      if (ij) yield [i, j];
      for (let k = j + 1; k < ids.length; k++) if (ij || fragile[k]) yield [i, j, k];
    }
}

/**
 * Meilleur emplacement, ou `null` si aucun poste n'est à sécuriser (ou n'est sécurisable) dans
 * la zone. `zone` limite la recherche autour d'une commune.
 */
export function chercherEmplacement(
  sim: SimNetwork,
  h: Hypotheses,
  estTerre: EstTerre,
  zone: Point | null = null,
): Emplacement | null {
  const { postes } = sim;
  const liens = liensDe(sim);
  const fragiles = postesFragiles(postes, liens);
  if (fragiles.size === 0) return null;

  // Emplacements possibles : à terre, à l'écart des postes, dans la zone demandée.
  const centre = zone ? [zone] : postes;
  const marge = zone ? 0.25 : 0.1;
  const lons = centre.map((p) => p.lon);
  const lats = centre.map((p) => p.lat);
  const sites: { point: Point; km: number[] }[] = [];
  for (let lon = Math.min(...lons) - marge; lon <= Math.max(...lons) + marge; lon += PAS_DEG)
    for (let lat = Math.min(...lats) - marge; lat <= Math.max(...lats) + marge; lat += PAS_DEG) {
      const point = { lon, lat };
      if (!estTerre(lon, lat)) continue;
      if (zone && distanceKm(zone, point) > RAYON_COMMUNE_KM) continue;
      const km = postes.map((p) => distanceKm(p, point));
      if (km.some((d) => d < ECART_MIN_KM)) continue;
      sites.push({
        point,
        km: km.map((d, i) => {
          const p = postes[i];
          return p && surTerre(p, point, estTerre) ? d : Infinity;
        }),
      });
    }

  const eurKm = h.sinuosite * h.aerien_eur_km;
  const ids = postes.map((p) => p.id);
  const avec = [...postes, { id: NOUVEAU, is_source: false }];
  let meilleur: Omit<Emplacement, 'ligneDirecte'> | null = null;
  let note = Infinity;
  for (const choix of choixVoisins(ids, fragiles)) {
    const voisins = choix.map((i) => ids[i] ?? '');
    const restants = postesFragiles(avec, [...liens, ...voisins.map((v): Lien => [NOUVEAU, v])]);
    if (restants.has(NOUVEAU)) continue;
    const securises = [...fragiles].filter((id) => !restants.has(id));
    if (securises.length === 0) continue;
    const fixe = 2 * h.cellule_eur * choix.length;
    for (const { point, km } of sites) {
      let total = 0;
      for (const i of choix) total += km[i] ?? Infinity;
      const coutEur = fixe + total * eurKm;
      // À note égale, le plus de postes sécurisés.
      const n = coutEur / securises.length;
      if (n < note || (n === note && securises.length > (meilleur?.securises.length ?? 0))) {
        note = n;
        meilleur = { ...point, voisins, securises, coutEur };
      }
    }
  }
  if (!meilleur) return null;

  // Honnêteté : une simple ligne entre deux postes suffirait-elle, pour moins cher ?
  let ligneDirecte: Emplacement['ligneDirecte'] = null;
  for (const [i, a] of postes.entries())
    for (const b of postes.slice(i + 1)) {
      const coutEur = 2 * h.cellule_eur + distanceKm(a, b) * eurKm;
      if (coutEur >= (ligneDirecte?.coutEur ?? meilleur.coutEur)) continue;
      if (sontRelies(sim, a.id, b.id) || !surTerre(a, b, estTerre)) continue;
      const restants = postesFragiles(postes, [...liens, [a.id, b.id]]);
      if (meilleur.securises.some((id) => restants.has(id))) continue;
      ligneDirecte = { posteA: a.id, posteB: b.id, coutEur };
    }
  return { ...meilleur, ligneDirecte };
}
