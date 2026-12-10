import { PathLayer } from '@deck.gl/layers';
import { PathStyleExtension, type PathStyleExtensionProps } from '@deck.gl/extensions';
import type { LigneFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';

export interface LignesLayerOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  visible: boolean;
}

/** Largeur du trait en pixels ; le décalage des circuits _A/_B s'exprime en multiples de celle-ci. */
const LINE_WIDTH_PX = 3;
/** Écart entre deux circuits parallèles, en largeurs de trait. */
const CIRCUIT_SPACING = 0.9;

/**
 * Lignes HTB. Les circuits parallèles (`_A` / `_B`) sont écartés à l'écran grâce à
 * `offset_index`, fourni par le backend.
 */
export function createLignesLayer({ lignes, getColor, visible }: LignesLayerOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: 'lignes',
    data: lignes,
    visible,
    pickable: true,
    getPath: (d) => d.geometry.coordinates as [number, number][],
    getColor,
    getWidth: LINE_WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    extensions: [new PathStyleExtension({ offset: true })],
    getOffset: (d) => d.properties.offset_index * CIRCUIT_SPACING,
    updateTriggers: { getColor },
  });
}
