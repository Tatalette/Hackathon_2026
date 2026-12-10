import { PathLayer } from '@deck.gl/layers';
import { PathStyleExtension, type PathStyleExtensionProps } from '@deck.gl/extensions';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import { hexToRgba } from '../../utils/color';
import { couleurTension } from '../colorModes';
import data from '../data/interconnexions.json';
import { ALWAYS_ON_TOP, type Terrain3D } from '../terrain/terrain3d';

export interface InterconnexionProps {
  id: string;
  nom: string;
  tension_kv: number;
  courant: 'continu' | 'alternatif';
  pose: 'aerien' | 'sous-marin';
}

export type InterconnexionFeature = Feature<LineString, InterconnexionProps>;

/**
 * Liaisons SACOI (200 kV continu, Italie – Corse – Sardaigne) et SARCO (150 kV, Corse –
 * Sardaigne). Elles ne figurent pas dans `GET /network` : tracés indicatifs, simplifiés, repris
 * de la maquette Courant.
 */
export const INTERCONNEXIONS = (
  data as unknown as FeatureCollection<LineString, InterconnexionProps>
).features;

const WIDTH_PX = 4;
const DASH_SOUS_MARIN: [number, number] = [2.5, 1.5];
const DASH_NONE: [number, number] = [0, 0];

export function createInterconnexionsLayer({
  visible,
  terrain,
}: {
  visible: boolean;
  terrain: Terrain3D | null;
}) {
  return new PathLayer<InterconnexionFeature, PathStyleExtensionProps<InterconnexionFeature>>({
    id: 'interconnexions',
    data: INTERCONNEXIONS,
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPath: (d) => d.geometry.coordinates as [number, number][],
    getColor: (d) => hexToRgba(couleurTension(d.properties.tension_kv)),
    getWidth: WIDTH_PX,
    widthUnits: 'pixels',
    capRounded: true,
    jointRounded: true,
    extensions: [new PathStyleExtension({ dash: true })],
    getDashArray: (d) => (d.properties.pose === 'sous-marin' ? DASH_SOUS_MARIN : DASH_NONE),
    dashJustified: true,
  });
}
