/**
 * Étiquettes qui se chevauchent à l'écran : la plus importante reste, les autres s'effacent (et
 * réapparaissent en zoomant). Le tri est fait ici, en JavaScript, sur les boîtes des textes
 * projetés à l'écran ; l'extension de collision de deck.gl ne fonctionne pas quand deck.gl
 * dessine dans la carte MapLibre (mode « interleaved »).
 *
 * Ordre : villes, de la plus peuplée à la moins peuplée ; puis noms des postes, du plus important
 * dans le réseau (poste source, nombre de liaisons) au moins important ; puis sommets.
 */
import type { LigneFeature, PosteFeature } from '../types/api';
import type { Place } from './places';

/** Propriétés ajoutées aux couches qui participent au tri (textes, points des villes). */
export interface EtiquetteProps<D> {
  /** Importance d'une étiquette : la plus haute l'emporte en cas de chevauchement. */
  prioriteEtiquette: (d: D) => number;
  /** Objet désigné (ex. identifiant du poste) : son propre point ne masque pas son nom. */
  ancreEtiquette?: (d: D) => string;
  /** Vrai pour les noms des villes : affichés au premier plan, ils ignorent les points. */
  auDessusDesPoints?: boolean;
}

/** Propriétés des couches de points qui font obstacle aux noms (points des postes). */
export interface ObstacleProps<D> {
  obstacleEtiquette: true;
  ancreEtiquette: (d: D) => string;
}

/** Points des villes : sous les noms des villes, au-dessus des noms des postes. Masqués s'ils
 *  tombent sur un point de poste (on les confondrait). */
export const PRIORITE_POINT_VILLE = 450;

/** Villes : de 500 (village) à 1000 (≥ 100 000 habitants), sur une échelle logarithmique. */
export function prioriteVille(ville: Place): number {
  const habitants = Math.max(1, ville.population ?? 1);
  return Math.round(500 + Math.min(500, (Math.log10(habitants) / 5) * 500));
}

/** Sommets : sous tout le reste, les plus hauts d'abord (altitude lue à la fin du nom). */
export function prioriteSommet(sommet: Place): number {
  const altitude = Number(/(\d+)\s*$/.exec(sommet.name)?.[1] ?? 0);
  return -1000 + Math.round(altitude / 10);
}

/**
 * Postes : de 0 à 400. Un poste source compte pour 4 liaisons ; chaque liaison distincte (les
 * circuits A / B comptent une fois) ajoute 40.
 */
export function prioritesPostes(
  postes: PosteFeature[],
  lignes: LigneFeature[],
): Map<string, number> {
  const liaisons = new Map<string, Set<string>>();
  for (const l of lignes) {
    for (const p of [l.properties.poste_a, l.properties.poste_b]) {
      const set = liaisons.get(p) ?? new Set<string>();
      set.add(l.properties.liaison);
      liaisons.set(p, set);
    }
  }
  return new Map(
    postes.map((p) => {
      const n = (liaisons.get(p.properties.id)?.size ?? 0) + (p.properties.is_source ? 4 : 0);
      return [p.properties.id, Math.min(400, n * 40)];
    }),
  );
}

/** Boîte d'une étiquette à l'écran (px) : [gauche, haut, droite, bas]. */
export type Boite = [number, number, number, number];

export interface Candidat {
  cle: string;
  /** Texte affiché : deux étiquettes identiques et proches ne s'affichent qu'une fois. */
  texte?: string;
  boite: Boite;
  priorite: number;
  /** Objet désigné : un obstacle de même ancre ne masque pas ce candidat. */
  ancre?: string;
  /** Obstacle : toujours affiché, il masque les candidats moins prioritaires qu'il touche. */
  obstacle?: boolean;
  /** Ignore les obstacles (noms des villes, dessinés par-dessus). */
  auDessus?: boolean;
}

/** Marge entre deux étiquettes gardées (px). */
const MARGE_PX = 2;
/** Un même nom (la ville et le poste de Bastia) n'est répété qu'à plus de cette distance (px). */
const DOUBLON_PX = 80;

const chevauche = (a: Boite, b: Boite) =>
  a[0] < b[2] + MARGE_PX &&
  b[0] < a[2] + MARGE_PX &&
  a[1] < b[3] + MARGE_PX &&
  b[1] < a[3] + MARGE_PX;

/**
 * Étiquettes gardées : de la plus importante à la moins importante, chacune n'est gardée que si
 * elle ne chevauche aucune étiquette déjà gardée. À priorité égale, l'ordre des candidats
 * départage (tri stable).
 */
export function choisirEtiquettes(candidats: Candidat[]): Set<string> {
  const obstacles = candidats.filter((c) => c.obstacle);
  const gardees: Candidat[] = [];
  for (const c of candidats.filter((c) => !c.obstacle).sort((a, b) => b.priorite - a.priorite)) {
    const masquee =
      (!c.auDessus &&
        obstacles.some(
          (o) => o.priorite > c.priorite && o.ancre !== c.ancre && chevauche(o.boite, c.boite),
        )) ||
      gardees.some(
        (g) =>
          chevauche(g.boite, c.boite) ||
          (g.texte !== undefined && g.texte === c.texte && distance(g.boite, c.boite) < DOUBLON_PX),
      );
    if (!masquee) gardees.push(c);
  }
  return new Set(gardees.map((g) => g.cle));
}

/** Distance entre les centres de deux boîtes (px). */
function distance(a: Boite, b: Boite): number {
  return Math.hypot((a[0] + a[2] - b[0] - b[2]) / 2, (a[1] + a[3] - b[1] - b[3]) / 2);
}

/**
 * Boîte d'un texte à partir de son point d'ancrage à l'écran, comme deck.gl le place :
 * ancre horizontale (`start` / `middle` / `end`) et ligne de base (`top` / `center` / `bottom`).
 */
export function boiteTexte(
  x: number,
  y: number,
  largeur: number,
  hauteur: number,
  ancre: string,
  ligneDeBase: string,
): Boite {
  const gauche = ancre === 'start' ? x : ancre === 'end' ? x - largeur : x - largeur / 2;
  const haut = ligneDeBase === 'top' ? y : ligneDeBase === 'bottom' ? y - hauteur : y - hauteur / 2;
  return [gauche, haut, gauche + largeur, haut + hauteur];
}
