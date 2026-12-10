/**
 * Fond « Satellite naturel » : teintes hypsométriques (maquis vert, roche, sommets enneigés),
 * bathymétrie bleue et ombrage du relief. Rendu proche d'une vue aérienne, sans imagerie.
 */
import type { StyleSpecification } from 'maplibre-gl';
import { demRasterSource, TERRAIN_SOURCE_ID, terrainSource } from './demSource';
import { seaMaskLayer } from './seaMask';

export const NATUREL_SEA = '#2f6f9f';

export function buildNaturelStyle(): StyleSpecification {
  return {
    version: 8,
    sources: { dem: demRasterSource, [TERRAIN_SOURCE_ID]: terrainSource },
    layers: [
      { id: 'fond', type: 'background', paint: { 'background-color': NATUREL_SEA } },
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
            '#2f6f9f',
            -300,
            '#3d83b5',
            -30,
            '#5aa3cf',
            -1,
            '#7cc0e0',
            0,
            '#a9c99a',
            300,
            '#9fbf86',
            800,
            '#b5c592',
            1400,
            '#c9c3a3',
            1900,
            '#d9d4c8',
            2300,
            '#f2f2f0',
            2700,
            '#ffffff',
          ],
        },
      },
      {
        id: 'ombrage',
        type: 'hillshade',
        source: 'dem',
        paint: {
          'hillshade-shadow-color': '#3b4a3a',
          'hillshade-highlight-color': '#fffdf5',
          'hillshade-accent-color': '#5d6b55',
          'hillshade-exaggeration': 0.6,
        },
      },
      seaMaskLayer([
        [-2000, '#2f6f9f'],
        [-300, '#3d83b5'],
        [-30, '#5aa3cf'],
        [-1, '#7cc0e0'],
      ]),
    ],
  };
}
