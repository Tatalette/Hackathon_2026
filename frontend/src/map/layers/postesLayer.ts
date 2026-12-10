import { ScatterplotLayer } from '@deck.gl/layers';
import type { ObstacleProps } from '../etiquettes';
import type { PosteFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';
import { type LonLat } from '../../utils/terrain';
import { ALWAYS_ON_TOP, posteAltitude, type Terrain3D } from '../terrain/terrain3d';

export interface PostesLayerOptions {
  postes: PosteFeature[];
  getColor: (poste: PosteFeature) => Rgba;
  visible: boolean;
  /** Change dès que les états changent, pour que deck.gl recalcule les couleurs. */
  stateKey: unknown;
  /** Fondu des couleurs au changement d'état (coupé pendant la lecture : il relit le GPU). */
  animer?: boolean;
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
}

const RADIUS_PX = 6;
const SOURCE_RADIUS_PX = 8;

/**
 * Postes 90 kV ; les postes sources sont légèrement plus gros.
 * En 3D, les points sont posés sur le relief et toujours tournés vers la caméra.
 */
export function createPostesLayer({
  postes,
  getColor,
  visible,
  stateKey,
  terrain,
  animer = true,
}: PostesLayerOptions) {
  return new ScatterplotLayer<PosteFeature, ObstacleProps<PosteFeature>>({
    id: 'postes',
    // Aucun nom (hors celui du poste) ne se pose sur un point de poste : voir etiquettes.ts.
    obstacleEtiquette: true,
    ancreEtiquette: (d) => d.properties.id,
    data: postes,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    billboard: terrain !== null,
    getPosition: (d) => {
      const [lon, lat] = d.geometry.coordinates as LonLat;
      return terrain ? [lon, lat, posteAltitude(terrain, d.properties.id)] : [lon, lat];
    },
    getRadius: (d) => (d.properties.is_source ? SOURCE_RADIUS_PX : RADIUS_PX),
    radiusUnits: 'pixels',
    getFillColor: getColor,
    stroked: true,
    getLineColor: [255, 255, 255, 255],
    lineWidthUnits: 'pixels',
    getLineWidth: 1.5,
    transitions: animer ? { getFillColor: 250 } : {},
    updateTriggers: { getFillColor: stateKey, getPosition: terrain },
  });
}

export interface PostesGlowOptions {
  postes: PosteFeature[];
  /** Vrai si au moins une ligne du poste est disponible (aura verte), faux sinon (rouge). */
  isConnected: (poste: PosteFeature) => boolean;
  visible: boolean;
  stateKey: unknown;
  /** Fondu des couleurs au changement d'état (coupé pendant la lecture : il relit le GPU). */
  animer?: boolean;
  terrain: Terrain3D | null;
}

const GLOW_CONNECTED: [number, number, number] = [46, 230, 110];
const GLOW_ISOLATED: [number, number, number] = [255, 45, 45];
/** Portée de l'aura au-delà du rayon du point (px) et nombre d'anneaux du fondu. */
const GLOW_REACH_PX = 13;
const GLOW_STEPS = 7;
/**
 * Anneaux superposés, du plus petit au plus large : chacun ajoute un peu d'opacité, si bien
 * que l'aura est dense contre le point et s'éteint doucement vers l'extérieur.
 */
const GLOW_RINGS = Array.from({ length: GLOW_STEPS }, (_, i) => {
  const t = (i + 1) / GLOW_STEPS;
  return { extra: GLOW_REACH_PX * t, alpha: Math.round(46 * (1 - t) + 10) };
});

interface GlowRing {
  poste: PosteFeature;
  extra: number;
  alpha: number;
}

/**
 * Aura lumineuse sous chaque poste, qui s'estompe vers l'extérieur : verte si au moins une de
 * ses lignes est disponible, rouge si toutes sont hors service. (La couleur du point, elle,
 * reste le statut d'alimentation calculé par le backend.) Des anneaux translucides superposés donnent un fondu doux sans flou coûteux.
 */
export function createPostesGlowLayer({
  postes,
  isConnected,
  visible,
  stateKey,
  terrain,
  animer = true,
}: PostesGlowOptions) {
  const rings: GlowRing[] = GLOW_RINGS.flatMap((r) => postes.map((poste) => ({ poste, ...r })));
  return new ScatterplotLayer<GlowRing>({
    id: 'postes-aura',
    data: rings,
    visible,
    pickable: false,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    billboard: terrain !== null,
    getPosition: ({ poste }) => {
      const [lon, lat] = poste.geometry.coordinates as LonLat;
      return terrain ? [lon, lat, posteAltitude(terrain, poste.properties.id)] : [lon, lat];
    },
    getRadius: ({ poste, extra }) =>
      (poste.properties.is_source ? SOURCE_RADIUS_PX : RADIUS_PX) + extra,
    radiusUnits: 'pixels',
    getFillColor: ({ poste, alpha }) => [
      ...(isConnected(poste) ? GLOW_CONNECTED : GLOW_ISOLATED),
      alpha,
    ],
    transitions: animer ? { getFillColor: 250 } : {},
    updateTriggers: { getFillColor: stateKey, getPosition: terrain },
  });
}
