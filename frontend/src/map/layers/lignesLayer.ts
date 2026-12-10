import { PathLayer } from '@deck.gl/layers';
import { PathStyleExtension, type PathStyleExtensionProps } from '@deck.gl/extensions';
import type { LigneFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';
import { displayAltitude, type LonLat, type LonLatAlt } from '../../utils/terrain';
import { ALWAYS_ON_TOP, NETWORK_CLEARANCE_M, type Terrain3D } from '../terrain/terrain3d';
import { type Calendrier, avancement, portionTrace } from '../apparition';

/** Apparition en toile en cours : instant `t` (ms) du `calendrier`. `null` : réseau complet. */
export type ApparitionEnCours = { t: number; calendrier: Calendrier } | null;

export interface LignesLayerOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  /** Vrai si la ligne est hors service : tracé en pointillés, un peu plus épais. */
  isOff: (ligne: LigneFeature) => boolean;
  visible: boolean;
  /** Change dès que les états changent, pour que deck.gl recalcule couleurs et pointillés. */
  stateKey: unknown;
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
  apparition?: ApparitionEnCours;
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

/** Tracé d'une ligne : à plat en 2D, posé sur le profil du relief en 3D ; pendant l'apparition
 *  en toile, seule la part déjà tracée. */
function pathFor(terrain: Terrain3D | null, apparition: ApparitionEnCours = null) {
  const complet = (d: LigneFeature): LonLat[] | LonLatAlt[] => {
    const profile = terrain?.profile.lignes.get(d.properties.id);
    if (!terrain || !profile) return d.geometry.coordinates as LonLat[];
    return profile.map(([lon, lat, alt]): LonLatAlt => [
      lon,
      lat,
      displayAltitude(alt, terrain.exaggeration, NETWORK_CLEARANCE_M),
    ]);
  };
  if (!apparition) return complet;
  return (d: LigneFeature): LonLat[] | LonLatAlt[] => {
    const a = apparition.calendrier.lignes.get(d.properties.id);
    return portionTrace<number[]>(complet(d), avancement(a, apparition.t), a?.depuisB ?? false) as
      LonLat[] | LonLatAlt[];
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
  apparition = null,
}: LignesLayerOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: 'lignes',
    data: lignes,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath: pathFor(terrain, apparition),
    getColor,
    getWidth: (d) => (isOff(d) ? LINE_WIDTH_OFF_PX : LINE_WIDTH_PX),
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ offset: true, dash: true })],
    getOffset: (d) => d.properties.offset_index * CIRCUIT_SPACING,
    getDashArray: (d) => (isOff(d) ? DASH_OFF : DASH_NONE),
    dashJustified: true,
    transitions: { getColor: COLOR_TRANSITION_MS },
    updateTriggers: {
      getColor: stateKey,
      getWidth: stateKey,
      getDashArray: stateKey,
      getPath: [terrain, apparition?.t ?? null],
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
  apparition?: ApparitionEnCours;
}

export function createLignesHaloLayer({
  lignes,
  getColor,
  visible,
  terrain,
  apparition = null,
}: LignesHaloOptions) {
  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: 'lignes-halo',
    data: lignes,
    visible,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath: pathFor(terrain, apparition),
    getColor,
    getWidth: HALO_WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ offset: true })],
    // Le décalage s'exprime en largeurs de trait : on le ramène à celle des lignes.
    getOffset: (d) => (d.properties.offset_index * CIRCUIT_SPACING * LINE_WIDTH_PX) / HALO_WIDTH_PX,
    updateTriggers: { getColor, getPath: [terrain, apparition?.t ?? null] },
  });
}
