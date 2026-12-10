import { ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { Place } from '../places';
import type { LabelTheme } from '../labelTheme';

export interface PlacesLayersOptions {
  id: 'villes' | 'sommets';
  places: Place[];
  theme: LabelTheme;
  visible: boolean;
}

/**
 * Repères du fond de carte (villes, sommets) : un petit cercle + un libellé au-dessus.
 * Les sommets sont plus discrets que les villes pour ne pas concurrencer le réseau.
 */
export function createPlacesLayers({ id, places, theme, visible }: PlacesLayersOptions) {
  const isCity = id === 'villes';
  return [
    new ScatterplotLayer<Place>({
      id: `${id}-points`,
      data: places,
      visible,
      getPosition: (d) => [d.lon, d.lat],
      getRadius: isCity ? 3.5 : 2.5,
      radiusUnits: 'pixels',
      getFillColor: [255, 255, 255, 255],
      stroked: true,
      getLineColor: [20, 30, 45, 255],
      lineWidthUnits: 'pixels',
      getLineWidth: 1.5,
    }),
    new TextLayer<Place>({
      id: `${id}-noms`,
      data: places,
      visible,
      getPosition: (d) => [d.lon, d.lat],
      getText: (d) => d.name,
      getSize: isCity ? 13 : 11,
      getColor: isCity ? theme.placeText : theme.placeTextMuted,
      getPixelOffset: [0, -10],
      getAlignmentBaseline: 'bottom',
      fontFamily: 'system-ui, sans-serif',
      fontWeight: isCity ? 700 : 500,
      characterSet: 'auto',
      fontSettings: { sdf: true },
      outlineWidth: 4,
      outlineColor: theme.placeOutline,
    }),
  ];
}
