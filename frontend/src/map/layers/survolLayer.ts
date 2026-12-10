/**
 * Surbrillance de la liaison survolée : anneaux autour des deux postes qu'elle relie et nom de
 * chaque poste, en étiquettes sur fond clair (le nom de la liaison est dans l'infobulle).
 * Ces étiquettes passent devant tout et ne sont jamais effacées par le tri des noms.
 */
import { ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { Layer, Position } from '@deck.gl/core';
import type { LigneFeature, PosteFeature } from '../../types/api';
import { createLignesHaloLayer } from './lignesLayer';
import { type StationNames, stationLabel } from '../../utils/placeNames';
import type { LonLat } from '../../utils/terrain';
import { ALWAYS_ON_TOP, posteAltitude, type Terrain3D } from '../terrain/terrain3d';

export const ID_SURVOL = 'survol-liaison';
const ID_SURVOL_HALO = `${ID_SURVOL}-halo`;

/** Orange EDF : la surbrillance se distingue du bleu de la sélection. */
export const COULEUR_SURVOL: [number, number, number] = [254, 88, 21];
const BLEU_EDF: [number, number, number, number] = [0, 26, 112, 255];

interface Etiquette {
  position: Position;
  texte: string;
}

export interface SurvolOptions {
  /** Circuits de la liaison survolée (vide : aucune surbrillance). */
  circuits: LigneFeature[];
  postes: PosteFeature[];
  names: StationNames;
  terrain: Terrain3D | null;
}

/** Halo orange sous la liaison survolée : se dessine juste au-dessus du halo de sélection. */
export function createSurvolHaloLayer({
  circuits,
  terrain,
}: Pick<SurvolOptions, 'circuits' | 'terrain'>) {
  return createLignesHaloLayer({
    id: ID_SURVOL_HALO,
    lignes: circuits,
    getColor: () => [...COULEUR_SURVOL, 210],
    visible: circuits.length > 0,
    terrain,
  });
}

/** Anneaux et noms des deux postes : au-dessus de tout. */
export function createSurvolLayers({ circuits, postes, names, terrain }: SurvolOptions): Layer[] {
  const ligne = circuits[0];
  if (!ligne) return [];
  const { poste_a, poste_b } = ligne.properties;
  const extremites = postes.filter(
    (p) => p.properties.id === poste_a || p.properties.id === poste_b,
  );
  const positionPoste = (p: PosteFeature): Position => {
    const [lon, lat] = p.geometry.coordinates as LonLat;
    return terrain ? [lon, lat, posteAltitude(terrain, p.properties.id)] : [lon, lat];
  };
  // Le nom de la liaison est dans l'infobulle, à côté du curseur : ici, les deux postes.
  const etiquettes: Etiquette[] = extremites.map((p) => ({
    position: positionPoste(p),
    texte: stationLabel(p.properties.id, names),
  }));
  const parametres = terrain ? ALWAYS_ON_TOP : {};

  return [
    new ScatterplotLayer<PosteFeature>({
      id: `${ID_SURVOL}-postes`,
      data: extremites,
      parameters: parametres,
      billboard: terrain !== null,
      getPosition: positionPoste,
      getRadius: 13,
      radiusUnits: 'pixels',
      // Anneau seul : le point du poste garde sa couleur d'état.
      filled: false,
      stroked: true,
      getLineColor: [...COULEUR_SURVOL, 255],
      getLineWidth: 2.5,
      lineWidthUnits: 'pixels',
    }),
    new TextLayer<Etiquette>({
      id: `${ID_SURVOL}-noms`,
      data: etiquettes,
      parameters: parametres,
      getPosition: (d) => d.position,
      getText: (d) => d.texte,
      getSize: 12,
      getColor: BLEU_EDF,
      // Au-dessus du poste : l'infobulle de la liaison s'ouvre, elle, sous le curseur.
      getTextAnchor: 'middle',
      getAlignmentBaseline: 'bottom',
      getPixelOffset: [0, -18],
      fontFamily: 'system-ui, sans-serif',
      fontWeight: 700,
      characterSet: 'auto',
      background: true,
      backgroundPadding: [7, 4],
      backgroundBorderRadius: 6,
      getBackgroundColor: [255, 255, 255, 245],
      getBorderColor: [...COULEUR_SURVOL, 255],
      getBorderWidth: 1.5,
    }),
  ];
}
