import { TextLayer } from '@deck.gl/layers';
import type { PosteFeature } from '../../types/api';
import type { LabelTheme } from '../labelTheme';

export interface NomsLayerOptions {
  postes: PosteFeature[];
  theme: LabelTheme;
  visible: boolean;
}

/**
 * Nom des postes, placé à droite du point avec un liseré contrasté pour rester lisible.
 */
export function createNomsLayer({ postes, theme, visible }: NomsLayerOptions) {
  return new TextLayer<PosteFeature>({
    id: 'noms-postes',
    data: postes,
    visible,
    getPosition: (d) => d.geometry.coordinates as [number, number],
    getText: (d) => d.properties.id,
    getSize: 12,
    getColor: theme.posteText,
    getTextAnchor: 'start',
    getAlignmentBaseline: 'center',
    getPixelOffset: [10, 0],
    fontFamily: 'system-ui, sans-serif',
    fontWeight: 600,
    fontSettings: { sdf: true },
    outlineWidth: 4,
    outlineColor: theme.posteOutline,
    updateTriggers: { getColor: theme },
  });
}
