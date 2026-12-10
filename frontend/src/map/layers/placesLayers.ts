import { ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import {
  type EtiquetteProps,
  PRIORITE_POINT_VILLE,
  prioriteSommet,
  prioriteVille,
} from '../etiquettes';
import type { Place } from '../places';
import type { LabelTheme } from '../labelTheme';
import { placeAltitude, type Terrain3D } from '../terrain/terrain3d';

export interface PlacesLayersOptions {
  id: 'villes' | 'communes' | 'sommets';
  places: Place[];
  theme: LabelTheme;
  visible: boolean;
  /** Relief en 3D ; `null` en 2D. */
  terrain: Terrain3D | null;
}

/**
 * Repères du fond de carte (villes, sommets) : un petit cercle + un libellé au-dessus.
 * Les sommets sont plus discrets que les villes pour ne pas concurrencer le réseau.
 */
export function createPlacesLayers({ id, places, theme, visible, terrain }: PlacesLayersOptions) {
  const isCity = id === 'villes';
  const isCommune = id === 'communes';
  const getPosition = (d: Place): [number, number] | [number, number, number] =>
    terrain ? [d.lon, d.lat, placeAltitude(terrain, d.name)] : [d.lon, d.lat];

  return [
    new ScatterplotLayer<Place, Partial<EtiquetteProps<Place>>>({
      id: `${id}-points`,
      // Point de ville sur un point de poste : masqué, on les confondrait (le nom reste).
      prioriteEtiquette: isCity ? () => PRIORITE_POINT_VILLE : undefined,
      data: places,
      visible,
      billboard: terrain !== null,
      getPosition,
      getRadius: isCity ? 3.5 : isCommune ? 2 : 2.5,
      radiusUnits: 'pixels',
      getFillColor: isCommune ? [255, 255, 255, 180] : [255, 255, 255, 255],
      stroked: true,
      getLineColor: isCommune ? [20, 30, 45, 160] : [20, 30, 45, 255],
      lineWidthUnits: 'pixels',
      getLineWidth: isCommune ? 1 : 1.5,
      updateTriggers: { getPosition: terrain },
    }),
    new TextLayer<Place, EtiquetteProps<Place>>({
      id: `${id}-noms`,
      data: places,
      visible,
      getPosition,
      getText: (d) => d.name,
      getSize: isCity ? 13 : isCommune ? 10 : 11,
      getColor: isCity ? theme.placeText : theme.placeTextMuted,
      getPixelOffset: [0, isCommune ? -8 : -10],
      getAlignmentBaseline: 'bottom',
      fontFamily: 'system-ui, sans-serif',
      fontWeight: isCity ? 700 : isCommune ? 400 : 500,
      characterSet: 'auto',
      fontSettings: { sdf: true },
      outlineWidth: 4,
      outlineColor: theme.placeOutline,
      // Noms qui se chevauchent : le moins important s'efface (voir etiquettes.ts et MapView).
      prioriteEtiquette: isCity ? prioriteVille : prioriteSommet,
      // Les noms des villes passent au premier plan, par-dessus les points du réseau.
      auDessusDesPoints: isCity,
      updateTriggers: { getPosition: terrain },
    }),
  ];
}
