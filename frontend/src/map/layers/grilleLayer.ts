/**
 * Quadrillage « blueprint » du mode simulation : lignes bleues fines, renforcées toutes les
 * quatre cases. Le pas suit le zoom (une case fait toujours 30 à 60 px environ) et la grille ne
 * couvre que la vue actuelle, élargie d'une demi-vue de chaque côté. Elle reste en arrière-plan :
 * les traits sont coupés sur la terre, seule la mer est quadrillée.
 */
import { PathLayer } from '@deck.gl/layers';
import type { Rgba } from '../../utils/color';
import type { Terre } from '../terre';

export const ID_GRILLE = 'grille-simulation';

const BLEU_FIN: Rgba = [70, 160, 255, 70];
const BLEU_FORT: Rgba = [70, 160, 255, 150];
/** Taille visée d'une case, en pixels. */
const CASE_PX = 42;
/** Une ligne sur quatre est renforcée. */
const RENFORT = 4;
/** Pas de test terre / mer le long d'un trait (degrés, ≈ 150 m, la précision du terrain). */
const PAS_COTE = 0.0015;

interface Trait {
  path: [number, number][];
  fort: boolean;
}

export interface Grille {
  /** Pas (degrés) et zone couverte : on ne recrée la couche que s'ils changent. */
  pas: number;
  zone: [number, number, number, number];
  layer: PathLayer<Trait>;
}

/** Pas de la grille au zoom donné : puissance de 2 de degrés, ≈ CASE_PX à l'écran. */
export function pasGrille(zoom: number): number {
  const pxParDegre = (512 * 2 ** zoom) / 360;
  return 2 ** Math.round(Math.log2(CASE_PX / pxParDegre));
}

/** Vrai si la grille existante convient encore à la vue (même pas, vue couverte). */
export function grilleValable(
  grille: Grille | null,
  pas: number,
  [o, s, e, n]: [number, number, number, number],
): boolean {
  if (!grille || grille.pas !== pas) return false;
  const [go, gs, ge, gn] = grille.zone;
  return o >= go && s >= gs && e <= ge && n <= gn;
}

/** Grille couvrant la vue `[ouest, sud, est, nord]`, élargie pour suivre les déplacements. */
export function creerGrille(
  pas: number,
  [o, s, e, n]: [number, number, number, number],
  terre: Terre | null = null,
): Grille {
  const marge = RENFORT * pas;
  const lx = (e - o) / 2 + marge;
  const ly = (n - s) / 2 + marge;
  const fort = RENFORT * pas;
  const zone: Grille['zone'] = [
    Math.floor((o - lx) / fort) * fort,
    Math.max(-85, Math.floor((s - ly) / fort) * fort),
    Math.ceil((e + lx) / fort) * fort,
    Math.min(85, Math.ceil((n + ly) / fort) * fort),
  ];
  const [zo, zs, ze, zn] = zone;
  const traits: Trait[] = [];
  const estFort = (v: number) => Math.abs(v / fort - Math.round(v / fort)) < 1e-6;
  for (let i = 0, x = zo; x <= ze + 1e-9; x = zo + ++i * pas) {
    for (const path of enMer(x, zs, zn, true, terre)) traits.push({ path, fort: estFort(x) });
  }
  for (let i = 0, y = zs; y <= zn + 1e-9; y = zs + ++i * pas) {
    for (const path of enMer(y, zo, ze, false, terre)) traits.push({ path, fort: estFort(y) });
  }
  return {
    pas,
    zone,
    layer: new PathLayer<Trait>({
      id: ID_GRILLE,
      data: traits,
      getPath: (d) => d.path,
      getColor: (d) => (d.fort ? BLEU_FORT : BLEU_FIN),
      getWidth: (d) => (d.fort ? 1.2 : 0.8),
      widthUnits: 'pixels',
      pickable: false,
    }),
  };
}

/**
 * Parties en mer d'un trait de la grille : méridien (`vertical`, longitude `fixe`, latitudes
 * `debut` → `fin`) ou parallèle (latitude `fixe`, longitudes `debut` → `fin`).
 */
export function enMer(
  fixe: number,
  debut: number,
  fin: number,
  vertical: boolean,
  terre: Terre | null,
): [number, number][][] {
  const point = (t: number): [number, number] => (vertical ? [fixe, t] : [t, fixe]);
  if (!terre) return [[point(debut), point(fin)]];
  const [zo, zs, ze, zn] = terre.zone;
  const [bas, haut] = vertical ? [zs, zn] : [zo, ze];
  const traverse = vertical ? fixe >= zo && fixe <= ze : fixe >= zs && fixe <= zn;
  // Hors de la zone où il peut y avoir de la terre, le trait est entier.
  if (!traverse || fin <= bas || debut >= haut) return [[point(debut), point(fin)]];

  const morceaux: [number, number][][] = [];
  let depart: number | null = debut;
  const a = Math.max(debut, bas);
  const b = Math.min(fin, haut);
  for (let i = 0, t = a; t <= b; t = a + ++i * PAS_COTE) {
    const surTerre = vertical ? terre.estTerre(fixe, t) : terre.estTerre(t, fixe);
    if (surTerre && depart !== null) {
      if (t > depart) morceaux.push([point(depart), point(t)]);
      depart = null;
    } else if (!surTerre && depart === null) {
      depart = t;
    }
  }
  if (depart !== null) morceaux.push([point(depart), point(fin)]);
  return morceaux;
}
