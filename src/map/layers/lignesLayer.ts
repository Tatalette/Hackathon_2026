import { PathLayer } from '@deck.gl/layers';
import { PathStyleExtension, type PathStyleExtensionProps } from '@deck.gl/extensions';
import type { LigneFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';
import { displayAltitude, type LonLat, type LonLatAlt } from '../../utils/terrain';
import { ALWAYS_ON_TOP, NETWORK_CLEARANCE_M, type Terrain3D } from '../terrain/terrain3d';

export interface LignesLayerOptions {
  lignes: LigneFeature[];
  getColor: (ligne: LigneFeature) => Rgba;
  visible: boolean;
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
}

/** Largeur du trait en pixels ; le décalage des circuits _A/_B s'exprime en multiples de celle-ci. */
const LINE_WIDTH_PX = 3;
/** Écart entre deux circuits parallèles, en largeurs de trait. */
const CIRCUIT_SPACING = 0.9;

/**
 * Lignes HTB. Les circuits parallèles (`_A` / `_B`) sont écartés à l'écran grâce à
 * `offset_index`, fourni par le backend. En 3D, chaque ligne suit le profil du relief.
 */
export function createLignesLayer({ lignes, getColor, visible, terrain }: LignesLayerOptions) {
  const getPath = (d: LigneFeature): LonLat[] | LonLatAlt[] => {
    const profile = terrain?.profile.lignes.get(d.properties.id);
    if (!terrain || !profile) return d.geometry.coordinates as LonLat[];
    return profile.map(([lon, lat, alt]): LonLatAlt => [
      lon,
      lat,
      displayAltitude(alt, terrain.exaggeration, NETWORK_CLEARANCE_M),
    ]);
  };

  return new PathLayer<LigneFeature, PathStyleExtensionProps<LigneFeature>>({
    id: 'lignes',
    data: lignes,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath,
    getColor,
    getWidth: LINE_WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ offset: true })],
    getOffset: (d) => d.properties.offset_index * CIRCUIT_SPACING,
    updateTriggers: { getColor, getPath: terrain },
  });
}
