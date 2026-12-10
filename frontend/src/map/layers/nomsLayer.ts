import { TextLayer } from '@deck.gl/layers';
import type { PosteFeature } from '../../types/api';
import { type StationNames, stationLabel } from '../../utils/placeNames';
import type { LonLat } from '../../utils/terrain';
import type { LabelTheme } from '../labelTheme';
import { ALWAYS_ON_TOP, posteAltitude, type Terrain3D } from '../terrain/terrain3d';

export interface NomsLayerOptions {
  postes: PosteFeature[];
  /** Noms lisibles (commune la plus proche) ; à défaut, l'identifiant anonymisé. */
  names: StationNames;
  theme: LabelTheme;
  visible: boolean;
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
}

/** Nom des postes, placé à droite du point avec un liseré contrasté pour rester lisible. */
export function createNomsLayer({ postes, names, theme, visible, terrain }: NomsLayerOptions) {
  return new TextLayer<PosteFeature>({
    id: 'noms-postes',
    data: postes,
    visible,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    getPosition: (d) => {
      const [lon, lat] = d.geometry.coordinates as LonLat;
      return terrain ? [lon, lat, posteAltitude(terrain, d.properties.id)] : [lon, lat];
    },
    getText: (d) => stationLabel(d.properties.id, names),
    getSize: 12,
    getColor: theme.posteText,
    getTextAnchor: 'start',
    getAlignmentBaseline: 'center',
    getPixelOffset: [10, 0],
    fontFamily: 'system-ui, sans-serif',
    fontWeight: 600,
    // Jeu de caractères calculé d'après les textes : accents (Aléria, Sartène…) compris.
    characterSet: 'auto',
    fontSettings: { sdf: true },
    outlineWidth: 4,
    outlineColor: theme.posteOutline,
    updateTriggers: { getColor: theme, getPosition: terrain, getText: names },
  });
}
