/**
 * Fond hors connexion : mer + contour simplifié de la Corse, sans aucune tuile distante.
 */
import type { StyleSpecification } from 'maplibre-gl';
import { CORSE_OUTLINE } from './corseOutline';

export function buildOfflineStyle(): StyleSpecification {
  return {
    version: 8,
    sources: { corse: { type: 'geojson', data: CORSE_OUTLINE } },
    layers: [
      { id: 'mer', type: 'background', paint: { 'background-color': '#dfe9f2' } },
      { id: 'corse-terre', type: 'fill', source: 'corse', paint: { 'fill-color': '#f7f5ef' } },
      {
        id: 'corse-cote',
        type: 'line',
        source: 'corse',
        paint: { 'line-color': '#9aa7b3', 'line-width': 1 },
      },
    ],
  };
}
