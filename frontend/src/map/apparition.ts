/**
 * Apparition du réseau « en toile » : au passage 2D ⇄ 3D (et au premier affichage), les liaisons
 * se tracent de proche en proche depuis le poste au centre du maillage, comme une toile qui se
 * tisse. Chaque poste apparaît quand la vague l'atteint, puis ses liaisons partent vers ses
 * voisins. Fonctions pures, testées ; l'horloge est dans `useApparition`.
 */
import type { LigneFeature, PosteFeature } from '../types/api';

/** Durée visée pour tout le réseau, et bornes du pas entre deux « anneaux » de postes (ms). */
const DUREE_VISEE_MS = 2400;
const PAS_MIN_MS = 160;
const PAS_MAX_MS = 360;

export interface ApparitionLigne {
  /** Début du tracé (ms depuis le départ de l'animation). */
  debut: number;
  duree: number;
  /** Vrai si le tracé part de `poste_b` (le poste atteint en premier). */
  depuisB: boolean;
}

export interface Calendrier {
  lignes: Map<string, ApparitionLigne>;
  /** Instant où chaque poste apparaît (ms). */
  postes: Map<string, number>;
  /** Fin de l'animation (ms). */
  fin: number;
}

/** Profondeur de chaque poste depuis `racine` (parcours en largeur). */
function profondeurs(racine: string, voisins: Map<string, Set<string>>): Map<string, number> {
  const prof = new Map([[racine, 0]]);
  const file = [racine];
  for (let i = 0; i < file.length; i++) {
    const p = file[i] as string;
    const d = prof.get(p) as number;
    for (const v of voisins.get(p) ?? []) {
      if (!prof.has(v)) {
        prof.set(v, d + 1);
        file.push(v);
      }
    }
  }
  return prof;
}

/**
 * Ordre d'apparition : pour chaque partie connexe du réseau, la vague part de son poste central
 * (celui dont le poste le plus éloigné est le plus proche, en nombre de liaisons).
 */
export function calendrierApparition(lignes: LigneFeature[], postes: PosteFeature[]): Calendrier {
  const voisins = new Map<string, Set<string>>();
  const relier = (a: string, b: string) => {
    const set = voisins.get(a) ?? new Set<string>();
    set.add(b);
    voisins.set(a, set);
  };
  for (const l of lignes) {
    relier(l.properties.poste_a, l.properties.poste_b);
    relier(l.properties.poste_b, l.properties.poste_a);
  }

  // Profondeur de chaque poste, partie connexe par partie connexe.
  const prof = new Map<string, number>();
  const ids = [...new Set([...postes.map((p) => p.properties.id), ...voisins.keys()])].sort();
  for (const id of ids) {
    if (prof.has(id)) continue;
    const partie = [...profondeurs(id, voisins).keys()];
    let centre = id;
    let meilleure = Infinity;
    let depuisCentre = new Map<string, number>();
    for (const candidat of partie) {
      const p = profondeurs(candidat, voisins);
      const excentricite = Math.max(...p.values());
      if (excentricite < meilleure) {
        meilleure = excentricite;
        centre = candidat;
        depuisCentre = p;
      }
    }
    for (const [poste, d] of depuisCentre) prof.set(poste, d);
    prof.set(centre, 0);
  }

  const profMax = Math.max(0, ...prof.values());
  const pas = Math.min(PAS_MAX_MS, Math.max(PAS_MIN_MS, DUREE_VISEE_MS / (profMax + 1)));

  const tempsPostes = new Map<string, number>();
  for (const [poste, d] of prof) tempsPostes.set(poste, d * pas);

  const tempsLignes = new Map<string, ApparitionLigne>();
  for (const l of lignes) {
    const a = prof.get(l.properties.poste_a) ?? 0;
    const b = prof.get(l.properties.poste_b) ?? 0;
    tempsLignes.set(l.properties.id, {
      debut: Math.min(a, b) * pas,
      duree: pas,
      depuisB: b < a,
    });
  }

  return { lignes: tempsLignes, postes: tempsPostes, fin: (profMax + 1) * pas };
}

/** Ralenti en fin de tracé. */
const adoucir = (t: number) => 1 - (1 - t) ** 3;

/** Part déjà tracée d'une ligne à l'instant `t` (0 à 1). */
export function avancement(a: ApparitionLigne | undefined, t: number): number {
  if (!a) return 1;
  return adoucir(Math.min(1, Math.max(0, (t - a.debut) / a.duree)));
}

type Point = number[];

/**
 * Portion d'un tracé : la part `f` depuis son début, ou depuis sa fin si `depuisFin`. Le sens du
 * tracé est conservé (le décalage des circuits A / B en dépend). Altitude interpolée en 3D.
 */
export function portionTrace<P extends Point>(trace: P[], f: number, depuisFin: boolean): P[] {
  if (f >= 1 || trace.length < 2) return trace;
  if (f <= 0) return [];
  const pts = depuisFin ? [...trace].reverse() : trace;
  // Longueurs en degrés, longitude ramenée à la latitude : assez juste pour un ordre de tracé.
  const k = Math.cos(((pts[0]?.[1] ?? 42) * Math.PI) / 180);
  const seg = pts.slice(1).map((p, i) => {
    const q = pts[i] as P;
    return Math.hypot(((p[0] ?? 0) - (q[0] ?? 0)) * k, (p[1] ?? 0) - (q[1] ?? 0));
  });
  let reste = seg.reduce((s, x) => s + x, 0) * f;
  const sortie: P[] = [pts[0] as P];
  for (let i = 0; i < seg.length; i++) {
    const l = seg[i] as number;
    const q = pts[i] as P;
    const p = pts[i + 1] as P;
    if (reste >= l) {
      sortie.push(p);
      reste -= l;
      continue;
    }
    const r = l === 0 ? 0 : reste / l;
    sortie.push(q.map((v, j) => v + ((p[j] ?? v) - v) * r) as P);
    break;
  }
  return depuisFin ? sortie.reverse() : sortie;
}
