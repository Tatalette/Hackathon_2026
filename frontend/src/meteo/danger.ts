/**
 * Lignes et postes HTB exposés à un vent violent, à l'instant affiché : un ouvrage est menacé
 * quand la rafale dépasse le seuil de vigilance en un point de son tracé. Les menaces proches
 * sont regroupées en une alerte (un panneau danger sur la carte), placée au point le plus exposé.
 *
 * Calcul fait sur la grille interpolée, comme le reste de l'affichage météo : les panneaux
 * apparaissent et disparaissent avec le vent, en continu.
 */
import type { LigneFeature, MeteoGrille, PosteFeature } from '../types/api';
import { ligneLabel, stationLabel, type StationNames } from '../utils/placeNames';
import { densifyPath, distanceKm, type LonLat } from '../utils/terrain';
import { rafaleEn, type Seuils } from './grille';

export interface Ouvrage {
  /** Identifiant du poste, ou de la liaison pour une ligne (circuits A et B confondus). */
  id: string;
  type: 'ligne' | 'poste';
  libelle: string;
  points: LonLat[];
}

export interface Menace {
  id: string;
  type: 'ligne' | 'poste';
  libelle: string;
  /** Point le plus exposé de l'ouvrage. */
  lon: number;
  lat: number;
  rafale: number;
}

export interface AlerteVent {
  /** Point le plus exposé de l'alerte (celui de sa première menace). */
  lon: number;
  lat: number;
  rafale: number;
  /** Ouvrages menacés, du plus exposé au moins exposé. */
  menaces: Menace[];
}

/** Couleur d'un panneau selon la rafale : jaune jusqu'à 90 km/h, orange jusqu'à 110, rouge au-delà. */
export type NiveauDanger = 'jaune' | 'orange' | 'rouge';
export const SEUIL_ORANGE_KMH = 90;
export const SEUIL_ROUGE_KMH = 110;

export function niveauDanger(rafale: number): NiveauDanger {
  if (rafale > SEUIL_ROUGE_KMH) return 'rouge';
  if (rafale >= SEUIL_ORANGE_KMH) return 'orange';
  return 'jaune';
}

/** Échantillonnage des lignes (km) : plus fin que la grille météo (≈ 11 km). */
const PAS_LIGNE_KM = 1;
/** Menaces regroupées sous un même panneau en deçà de cette distance (km). */
export const RAYON_ALERTE_KM = 15;

/** Postes et lignes HTB ; les circuits parallèles d'une même liaison ne comptent qu'une fois. */
export function ouvragesHtb(
  lignes: readonly LigneFeature[],
  postes: readonly PosteFeature[],
  names: StationNames,
): Ouvrage[] {
  const out: Ouvrage[] = postes.map((p) => ({
    id: p.properties.id,
    type: 'poste',
    libelle: stationLabel(p.properties.id, names),
    points: [p.geometry.coordinates as LonLat],
  }));
  const vues = new Set<string>();
  for (const l of lignes) {
    const { liaison, poste_a, poste_b } = l.properties;
    if (vues.has(liaison)) continue;
    vues.add(liaison);
    out.push({
      id: liaison,
      type: 'ligne',
      libelle: ligneLabel(poste_a, poste_b, names),
      points: densifyPath(l.geometry.coordinates as LonLat[], PAS_LIGNE_KM),
    });
  }
  return out;
}

/** Ouvrages où la rafale atteint le seuil de vigilance, chacun avec son point le plus exposé. */
export function menacesVent(
  g: MeteoGrille,
  t: number,
  s: Seuils,
  ouvrages: readonly Ouvrage[],
): Menace[] {
  const out: Menace[] = [];
  for (const o of ouvrages) {
    let max = -1;
    let point: LonLat | null = null;
    for (const p of o.points) {
      const r = rafaleEn(g, t, p[0], p[1]);
      if (r !== null && r > max) {
        max = r;
        point = p;
      }
    }
    if (point && max >= s.rafales_kmh.vigilance) {
      out.push({
        id: o.id,
        type: o.type,
        libelle: o.libelle,
        lon: point[0],
        lat: point[1],
        rafale: Math.round(max),
      });
    }
  }
  return out;
}

/** Regroupe les menaces proches : un panneau par groupe, au point le plus exposé. */
export function alertesVent(menaces: readonly Menace[], rayonKm = RAYON_ALERTE_KM): AlerteVent[] {
  const alertes: AlerteVent[] = [];
  const triees = [...menaces].sort((a, b) => b.rafale - a.rafale || a.id.localeCompare(b.id));
  for (const m of triees) {
    const proche = alertes.find((a) => distanceKm([a.lon, a.lat], [m.lon, m.lat]) <= rayonKm);
    if (proche) proche.menaces.push(m);
    else alertes.push({ lon: m.lon, lat: m.lat, rafale: m.rafale, menaces: [m] });
  }
  return alertes;
}

/** Libellé d'un panneau : l'ouvrage le plus exposé, le nombre d'autres, et la rafale. */
export function libelleAlerte(a: AlerteVent, avecRafale = true): string {
  const [premiere] = a.menaces;
  const autres = a.menaces.length - 1;
  const nom = premiere ? `${premiere.type === 'poste' ? 'Poste ' : ''}${premiere.libelle}` : '';
  const titre = `${nom}${autres > 0 ? ` +${autres}` : ''}`;
  return avecRafale ? `${titre}\nRafales ${a.rafale} km/h` : titre;
}
