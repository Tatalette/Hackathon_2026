import { ScatterplotLayer } from '@deck.gl/layers';
import type { GroupeElectrogene } from '../../types/api';
import type { Rgba } from '../../utils/color';
import { ALWAYS_ON_TOP, type Terrain3D } from '../terrain/terrain3d';

const RADIUS_PX = 5;

const COLORS: Record<GroupeElectrogene['etat'], Rgba> = {
  disponible: [34, 197, 94, 220],
  en_marche: [59, 130, 246, 220],
  maintenance: [234, 179, 8, 220],
  hors_service: [239, 68, 68, 220],
};

export interface GroupesElecLayerOptions {
  groupes: GroupeElectrogene[];
  visible: boolean;
  terrain: Terrain3D | null;
}

export function createGroupesElecLayer({ groupes, visible, terrain }: GroupesElecLayerOptions) {
  const data = groupes.filter((g) => g.lat != null && g.lon != null);
  return new ScatterplotLayer<GroupeElectrogene>({
    id: 'groupes-electrogenes',
    data,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPosition: (d) => [d.lon!, d.lat!],
    getRadius: RADIUS_PX,
    radiusUnits: 'pixels',
    getFillColor: (d) => COLORS[d.etat],
    stroked: true,
    getLineColor: [255, 255, 255, 180],
    getLineWidth: 1,
    lineWidthUnits: 'pixels',
  });
}
