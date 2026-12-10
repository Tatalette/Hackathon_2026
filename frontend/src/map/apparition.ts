/**
 * Apparition du réseau « en toile » : au passage 2D ⇄ 3D (et au premier affichage), les liaisons
 * se tracent de proche en proche depuis le poste au centre du maillage, comme une toile qui se
 * tisse entre les postes (eux restent affichés). Fonctions pures, testées ; l'horloge est dans
 * `MapView`, qui ne change que l'heure de la couche à chaque image.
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
  /** Instant où la vague atteint chaque poste (ms). */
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

/**
 * Instant (ms) où la vague atteint chaque point d'un tracé : de `debut` au premier point à
 * `debut + duree` au dernier (l'inverse si `depuisB`), avec un ralenti en fin de tracé. La carte
 * graphique n'affiche que les morceaux déjà atteints : chaque image ne change que l'heure.
 */
export function horodatage(trace: number[][], a: ApparitionLigne | undefined): number[] {
  if (!a) return trace.map(() => 0);
  // Longueurs en degrés, longitude ramenée à la latitude : assez juste pour un ordre de tracé.
  const k = Math.cos(((trace[0]?.[1] ?? 42) * Math.PI) / 180);
  const cumul = [0];
  for (let i = 1; i < trace.length; i++) {
    const p = trace[i] as number[];
    const q = trace[i - 1] as number[];
    const l = Math.hypot(((p[0] ?? 0) - (q[0] ?? 0)) * k, (p[1] ?? 0) - (q[1] ?? 0));
    cumul.push((cumul[i - 1] as number) + l);
  }
  const total = cumul[cumul.length - 1] || 1;
  return cumul.map((c) => {
    const f = a.depuisB ? 1 - c / total : c / total;
    // Part tracée = 1 - (1 - u)³ (u : part du temps) ; on en déduit l'instant u de chaque point.
    const u = 1 - Math.cbrt(1 - f);
    return a.debut + a.duree * u;
  });
}
