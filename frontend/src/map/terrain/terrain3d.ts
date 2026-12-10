/**
 * Paramètres partagés du mode 3D.
 */
import { displayAltitude } from '../../utils/terrain';
import type { TerrainProfile } from './useTerrainProfile';

/** Garde (m, avant exagération) entre le sol et les objets du réseau. */
export const NETWORK_CLEARANCE_M = 60;
/** Garde des libellés de lieux, un peu plus haute pour qu'ils ne frôlent pas les crêtes. */
export const PLACE_CLEARANCE_M = 120;

export const EXAGGERATION = { min: 1, max: 4, step: 0.5, default: 2 } as const;

/**
 * Caméra appliquée en passant en 3D : vue inclinée depuis le sud, centrée un peu au sud de l'île
 * pour que l'inclinaison la garde entière à l'écran.
 */
export const CAMERA_3D = {
  pitch: 60,
  bearing: -15,
  center: [9.08, 42.08] as [number, number],
  zoom: 8.5,
} as const;

/**
 * Paramètres GPU des couches du réseau en 3D : toujours dessinées au premier plan.
 * Le maillage du relief de MapLibre est simplifié selon le zoom et ne coïncide pas exactement avec
 * les altitudes échantillonnées : sans cela, des tronçons de lignes disparaîtraient sous les crêtes.
 */
export const ALWAYS_ON_TOP = { depthCompare: 'always', depthWriteEnabled: false } as const;
export const MAX_PITCH = 75;

/** Ce qu'il faut aux couches pour se poser sur le relief ; `null` en 2D. */
export interface Terrain3D {
  profile: TerrainProfile;
  exaggeration: number;
}

/** Altitude d'affichage d'un poste. */
export function posteAltitude(terrain: Terrain3D, posteId: string): number {
  return displayAltitude(
    terrain.profile.postes.get(posteId) ?? 0,
    terrain.exaggeration,
    NETWORK_CLEARANCE_M,
  );
}

/** Altitude d'affichage d'une ville ou d'un sommet. */
export function placeAltitude(terrain: Terrain3D, placeName: string): number {
  return displayAltitude(
    terrain.profile.places.get(placeName) ?? 0,
    terrain.exaggeration,
    PLACE_CLEARANCE_M,
  );
}
