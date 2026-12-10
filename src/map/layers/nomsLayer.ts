import { TextLayer } from '@deck.gl/layers';
import type { PosteFeature } from '../../types/api';
import { type StationNames, stationLabel } from '../../utils/placeNames';

export interface NomsLayerOptions {
  postes: PosteFeature[];
  names: StationNames;
  visible: boolean;
}

/** Nom des postes (commune la plus proche), placé à droite du point avec un liseré blanc pour rester lisible. */
export function createNomsLayer({ postes, names, visible }: NomsLayerOptions) {
  return new TextLayer<PosteFeature>({
    id: 'noms-postes',
    data: postes,
    visible,
    getPosition: (d) => d.geometry.coordinates as [number, number],
    getText: (d) => stationLabel(d.properties.id, names),
    // Jeu de caractères calculé d'après les textes : accents (Aléria, Sartène…) compris.
    characterSet: 'auto',
    updateTriggers: { getText: names },
    getSize: 12,
    getColor: [30, 30, 30, 255],
    getTextAnchor: 'start',
    getAlignmentBaseline: 'center',
    getPixelOffset: [10, 0],
    fontFamily: 'system-ui, sans-serif',
    fontSettings: { sdf: true },
    outlineWidth: 4,
    outlineColor: [255, 255, 255, 230],
  });
}
