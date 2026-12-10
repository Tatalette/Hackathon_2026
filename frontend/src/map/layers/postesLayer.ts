import { ScatterplotLayer } from '@deck.gl/layers';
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
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
  /** Pendant l'apparition en toile : taille de chaque poste (0 à 1, un peu plus en rebond). */
  echelle?: ((poste: PosteFeature) => number) | null;
  /** Change à chaque image de l'apparition. */
  echelleKey?: unknown;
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
  echelle = null,
  echelleKey = null,
}: PostesLayerOptions) {
  return new ScatterplotLayer<PosteFeature>({
    id: 'postes',
    data: postes,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    billboard: terrain !== null,
    getPosition: (d) => {
      const [lon, lat] = d.geometry.coordinates as LonLat;
      return terrain ? [lon, lat, posteAltitude(terrain, d.properties.id)] : [lon, lat];
    },
    getRadius: (d) =>
      (d.properties.is_source ? SOURCE_RADIUS_PX : RADIUS_PX) * (echelle ? echelle(d) : 1),
    radiusUnits: 'pixels',
    getFillColor: getColor,
    stroked: true,
    getLineColor: [255, 255, 255, 255],
    lineWidthUnits: 'pixels',
    getLineWidth: 1.5,
    transitions: { getFillColor: 250 },
    updateTriggers: {
      getFillColor: stateKey,
      getPosition: terrain,
      getRadius: echelleKey,
    },
  });
}
