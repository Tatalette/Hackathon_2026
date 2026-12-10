import { PathLayer } from '@deck.gl/layers';
import type { LigneHtaFeature } from '../../types/api';
import type { Rgba } from '../../utils/color';
import { ALWAYS_ON_TOP, type Terrain3D } from '../terrain/terrain3d';

const LINE_WIDTH_PX = 1.5;
const COLOR_AERIEN: Rgba = [0, 200, 255, 200];
const COLOR_SOUTERRAIN: Rgba = [0, 200, 255, 120];

export interface LignesHtaLayerOptions {
  lignes: LigneHtaFeature[];
  visible: boolean;
  terrain: Terrain3D | null;
}

export function createLignesHtaLayer({ lignes, visible, terrain }: LignesHtaLayerOptions) {
  return new PathLayer<LigneHtaFeature>({
    id: 'lignes-hta',
    data: lignes,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath: (d) => d.geometry.coordinates as [number, number][],
    getColor: (d) => (d.properties.aerien ? COLOR_AERIEN : COLOR_SOUTERRAIN),
    getWidth: LINE_WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
  });
}
