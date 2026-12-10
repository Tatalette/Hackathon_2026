import { TextLayer } from '@deck.gl/layers';
import type { PosteFeature } from '../../types/api';

export interface NomsLayerOptions {
  postes: PosteFeature[];
  visible: boolean;
}

/** Nom des postes, placé à droite du point avec un liseré blanc pour rester lisible. */
export function createNomsLayer({ postes, visible }: NomsLayerOptions) {
  return new TextLayer<PosteFeature>({
    id: 'noms-postes',
    data: postes,
    visible,
    getPosition: (d) => d.geometry.coordinates as [number, number],
    getText: (d) => d.properties.id,
    getSize: 12,
    getColor: [30, 30, 30, 255],
    getTextAnchor: 'start',
    getAlignmentBaseline: 'center',
    getPixelOffset: [10, 0],
    fontFamily: 'system-ui, sans-serif',
    fontSettings: { sdf: true },
    outlineWidth: 4,
    outlineColor: [255, 255, 255, 230],
  });
}
