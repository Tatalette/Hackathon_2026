import { TripsLayer } from '@deck.gl/geo-layers';
import { PathLayer } from '@deck.gl/layers';
import { PathStyleExtension, type PathStyleExtensionProps } from '@deck.gl/extensions';
import type { LigneFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';
import { displayAltitude, type LonLat, type LonLatAlt } from '../../utils/terrain';
import { ALWAYS_ON_TOP, NETWORK_CLEARANCE_M, type Terrain3D } from '../terrain/terrain3d';
import { type Calendrier, horodatage } from '../apparition';

/**
 * Apparition en toile : une couche « tissée » double les lignes le temps de l'animation.
 * `MapView` l'affiche à la place des lignes et fait avancer son `currentTime` de 0 à la fin,
 * image par image, sans recalculer les tracés (la carte graphique masque les morceaux pas encore
 * atteints). Elle n'a pas les pointillés : avec eux, elle dépasserait les 16 attributs par
 * sommet que permettent la plupart des cartes graphiques.
 */
export const ID_LIGNES = 'lignes';
export const ID_LIGNES_HALO = 'lignes-halo';
export const ID_LIGNES_TISSEES = 'lignes-tissees';

export interface LignesLayerOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  /** Vrai si la ligne est hors service : tracé en pointillés, un peu plus épais. */
  isOff: (ligne: LigneFeature) => boolean;
  visible: boolean;
  /** Change dès que les états changent, pour que deck.gl recalcule couleurs et pointillés. */
  stateKey: unknown;
  /** Fondu des couleurs au changement d'état (coupé pendant la lecture : il relit le GPU). */
  animer?: boolean;
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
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

/** Tracé d'une ligne : à plat en 2D, posé sur le profil du relief en 3D. */
export function pathFor(terrain: Terrain3D | null) {
  return (d: LigneFeature): LonLat[] | LonLatAlt[] => {
    const profile = terrain?.profile.lignes.get(d.properties.id);
    if (!terrain || !profile) return d.geometry.coordinates as LonLat[];
    return profile.map(([lon, lat, alt]): LonLatAlt => [
      lon,
      lat,
      displayAltitude(alt, terrain.exaggeration, NETWORK_CLEARANCE_M),
    ]);
  };
}

/**
 * Lignes HTB. Les circuits parallèles (`_A` / `_B`) sont écartés à l'écran grâce à
 * `offset_index`, fourni par le backend. En 3D, chaque ligne suit le profil du relief.
 */
export function createLignesLayer({
  lignes,
  getColor,
  isOff,
  visible,
  stateKey,
  terrain,
  animer = true,
}: LignesLayerOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: ID_LIGNES,
    data: lignes,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath: pathFor(terrain),
    getColor,
    getWidth: (d) => (isOff(d) ? LINE_WIDTH_OFF_PX : LINE_WIDTH_PX),
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ offset: true, dash: true })],
    getOffset: (d) => d.properties.offset_index * CIRCUIT_SPACING,
    getDashArray: (d) => (isOff(d) ? DASH_OFF : DASH_NONE),
    dashJustified: true,
    transitions: animer ? { getColor: COLOR_TRANSITION_MS } : {},
    updateTriggers: {
      getColor: stateKey,
      getWidth: stateKey,
      getDashArray: stateKey,
      getPath: terrain,
    },
  });
}

export interface LignesTisseesOptions extends Omit<LignesLayerOptions, 'visible'> {
  /** Ordre d'apparition en toile. */
  calendrier: Calendrier | null;
}

/** Double des lignes pour l'apparition en toile ; masqué hors animation (voir `MapView`). */
export function createLignesTisseesLayer({
  lignes,
  getColor,
  isOff,
  stateKey,
  terrain,
  calendrier,
}: LignesTisseesOptions) {
  const getPath = pathFor(terrain);
  return new TripsLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: ID_LIGNES_TISSEES,
    data: lignes,
    visible: false,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath,
    getTimestamps: (d) => horodatage(getPath(d), calendrier?.lignes.get(d.properties.id)),
    currentTime: 0,
    trailLength: Number.MAX_SAFE_INTEGER,
    fadeTrail: false,
    getColor,
    getWidth: (d) => (isOff(d) ? LINE_WIDTH_OFF_PX : LINE_WIDTH_PX),
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ offset: true })],
    getOffset: (d) => d.properties.offset_index * CIRCUIT_SPACING,
    updateTriggers: {
      getColor: stateKey,
      getWidth: stateKey,
      getPath: terrain,
      getTimestamps: [terrain, calendrier],
    },
  });
}

/** Halo de mise en évidence (ligne sélectionnée ou survolée), dessiné sous les lignes. */
const HALO_WIDTH_PX = 14;

export interface LignesHaloOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  visible: boolean;
  terrain: Terrain3D | null;
}

export function createLignesHaloLayer({ lignes, getColor, visible, terrain }: LignesHaloOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: ID_LIGNES_HALO,
    data: lignes,
    visible,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath: pathFor(terrain),
    getColor,
    getWidth: HALO_WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ offset: true })],
    // Le décalage s'exprime en largeurs de trait : on le ramène à celle des lignes.
    getOffset: (d) => (d.properties.offset_index * CIRCUIT_SPACING * LINE_WIDTH_PX) / HALO_WIDTH_PX,
    updateTriggers: { getColor, getPath: terrain },
  });
}
