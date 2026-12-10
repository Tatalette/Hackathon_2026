import { PathLayer } from '@deck.gl/layers';
import { PathStyleExtension, type PathStyleExtensionProps } from '@deck.gl/extensions';
import type { LigneFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';

export interface LignesLayerOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  /** Vrai si la ligne est hors service : tracé en pointillés, un peu plus épais. */
  isOff: (ligne: LigneFeature) => boolean;
  visible: boolean;
  /** Change dès que les états changent, pour que deck.gl recalcule couleurs et pointillés. */
  stateKey: unknown;
}

/** Largeur du trait en pixels ; le décalage des circuits _A/_B s'exprime en multiples de celle-ci. */
const LINE_WIDTH_PX = 3;
const LINE_WIDTH_OFF_PX = 4;
/** Écart entre deux circuits parallèles, en largeurs de trait. */
const CIRCUIT_SPACING = 0.9;
/** Pointillés des lignes hors service : [trait, espace], en largeurs de trait. */
const DASH_OFF: [number, number] = [2.2, 1.6];
const DASH_NONE: [number, number] = [0, 0];
/** Fondu de couleur quand on change de date sur la timeline. */
const COLOR_TRANSITION_MS = 250;

/**
 * Lignes HTB. Les circuits parallèles (`_A` / `_B`) sont écartés à l'écran grâce à
 * `offset_index`, fourni par le backend.
 */
export function createLignesLayer({
  lignes,
  getColor,
  isOff,
  visible,
  stateKey,
}: LignesLayerOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: 'lignes',
    data: lignes,
    visible,
    pickable: true,
    getPath: (d) => d.geometry.coordinates as [number, number][],
    getColor,
    getWidth: (d) => (isOff(d) ? LINE_WIDTH_OFF_PX : LINE_WIDTH_PX),
    widthUnits: 'pixels',
    capRounded: true,
    extensions: [new PathStyleExtension({ offset: true, dash: true })],
    getOffset: (d) => d.properties.offset_index * CIRCUIT_SPACING,
    getDashArray: (d) => (isOff(d) ? DASH_OFF : DASH_NONE),
    dashJustified: true,
    transitions: { getColor: COLOR_TRANSITION_MS },
    updateTriggers: { getColor: stateKey, getWidth: stateKey, getDashArray: stateKey },
  });
}

/** Halo de mise en évidence (ligne sélectionnée ou survolée), dessiné sous les lignes. */
const HALO_WIDTH_PX = 14;

export interface LignesHaloOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  visible: boolean;
}

export function createLignesHaloLayer({ lignes, getColor, visible }: LignesHaloOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: 'lignes-halo',
    data: lignes,
    visible,
    getPath: (d) => d.geometry.coordinates as [number, number][],
    getColor,
    getWidth: HALO_WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    extensions: [new PathStyleExtension({ offset: true })],
    // Le décalage s'exprime en largeurs de trait : on le ramène à celle des lignes.
    getOffset: (d) => (d.properties.offset_index * CIRCUIT_SPACING * LINE_WIDTH_PX) / HALO_WIDTH_PX,
    updateTriggers: { getColor },
  });
}
