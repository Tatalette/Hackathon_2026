import { ScatterplotLayer } from '@deck.gl/layers';
import type { PosteFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';

export interface PostesLayerOptions {
  postes: PosteFeature[];
  getColor: (poste: PosteFeature) => Rgba;
  visible: boolean;
  /** Change dès que les états changent, pour que deck.gl recalcule les couleurs. */
  stateKey: unknown;
}

const RADIUS_PX = 6;
const SOURCE_RADIUS_PX = 8;

/** Postes 90 kV ; les postes sources sont légèrement plus gros. */
export function createPostesLayer({ postes, getColor, visible, stateKey }: PostesLayerOptions) {
  return new ScatterplotLayer<PosteFeature>({
    id: 'postes',
    data: postes,
    visible,
    pickable: true,
    getPosition: (d) => d.geometry.coordinates as [number, number],
    getRadius: (d) => (d.properties.is_source ? SOURCE_RADIUS_PX : RADIUS_PX),
    radiusUnits: 'pixels',
    getFillColor: getColor,
    stroked: true,
    getLineColor: [255, 255, 255, 255],
    lineWidthUnits: 'pixels',
    getLineWidth: 1.5,
    transitions: { getFillColor: 250 },
    updateTriggers: { getFillColor: stateKey },
  });
}
