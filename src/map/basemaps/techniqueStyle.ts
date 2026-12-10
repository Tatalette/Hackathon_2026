/**
 * Fond « Plan technique » : mer bleu nuit, terre bleu acier ombrée, courbes de niveau blanches.
 * Lisible et sobre : le réseau électrique ressort par contraste.
 */
import type { StyleSpecification } from 'maplibre-gl';
import { contourSource, demRasterSource, TERRAIN_SOURCE_ID, terrainSource } from './demSource';
import { seaMaskLayer } from './seaMask';

export const TECHNIQUE_SEA = '#0b2540';

export function buildTechniqueStyle(): StyleSpecification {
  return {
    version: 8,
    sources: { dem: demRasterSource, contours: contourSource, [TERRAIN_SOURCE_ID]: terrainSource },
    layers: [
      { id: 'fond', type: 'background', paint: { 'background-color': TECHNIQUE_SEA } },
      {
        id: 'teinte',
        type: 'color-relief',
        source: 'dem',
        paint: {
          'color-relief-color': [
            'interpolate',
            ['linear'],
            ['elevation'],
            -2000,
            '#0b2540',
            -200,
            '#123459',
            -1,
            '#3a6f9e',
            0,
            '#5b8fbf',
            800,
            '#7aa7d1',
            1800,
            '#a5c6e6',
            2700,
            '#dbe9f6',
          ],
        },
      },
      {
        id: 'ombrage',
        type: 'hillshade',
        source: 'dem',
        paint: {
          'hillshade-shadow-color': '#0b2540',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#1d4a75',
          'hillshade-exaggeration': 0.45,
        },
      },
      seaMaskLayer([
        [-2000, '#0b2540'],
        [-200, '#123459'],
        [-1, '#2c5f8e'],
      ]),
      {
        id: 'courbes-mineures',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['all', ['==', ['get', 'level'], 0], ['>', ['get', 'ele'], 0]],
        paint: { 'line-color': 'rgba(255,255,255,0.35)', 'line-width': 0.6 },
      },
      {
        id: 'courbes-majeures',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['all', ['>', ['get', 'level'], 0], ['>', ['get', 'ele'], 0]],
        paint: { 'line-color': 'rgba(255,255,255,0.7)', 'line-width': 1.1 },
      },
      {
        id: 'trait-de-cote',
        type: 'line',
        source: 'contours',
        'source-layer': 'contours',
        filter: ['==', ['get', 'ele'], 0],
        paint: { 'line-color': '#ffffff', 'line-width': 1.4 },
      },
    ],
  };
}
