import type { Feature, Polygon } from 'geojson';

/**
 * Contour simplifié de la Corse (≈ 40 sommets), utilisé comme fond hors connexion.
 * Précision volontairement grossière : il sert de repère visuel, pas de référence géographique.
 */
export const CORSE_OUTLINE: Feature<Polygon> = {
  type: 'Feature',
  properties: { name: 'Corse' },
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [9.41, 43.01],
        [9.47, 42.98],
        [9.48, 42.83],
        [9.45, 42.7],
        [9.46, 42.6],
        [9.53, 42.45],
        [9.55, 42.3],
        [9.56, 42.15],
        [9.52, 42.0],
        [9.42, 41.88],
        [9.4, 41.75],
        [9.37, 41.64],
        [9.28, 41.55],
        [9.22, 41.42],
        [9.16, 41.37],
        [9.08, 41.4],
        [8.95, 41.48],
        [8.8, 41.57],
        [8.8, 41.68],
        [8.7, 41.72],
        [8.75, 41.86],
        [8.65, 41.9],
        [8.6, 41.97],
        [8.58, 42.05],
        [8.57, 42.15],
        [8.62, 42.25],
        [8.55, 42.32],
        [8.6, 42.4],
        [8.67, 42.5],
        [8.72, 42.58],
        [8.86, 42.64],
        [8.95, 42.65],
        [9.1, 42.72],
        [9.25, 42.72],
        [9.3, 42.78],
        [9.33, 42.9],
        [9.35, 42.98],
        [9.41, 43.01],
      ],
    ],
  },
};
