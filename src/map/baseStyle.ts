/**
 * Choix du fond de carte : style MapLibre en ligne si joignable, sinon fond minimal hors connexion
 * (mer + contour de la Corse en GeoJSON, sans tuiles).
 */
import type { StyleSpecification } from 'maplibre-gl';
import { CORSE_OUTLINE } from './corseOutline';

const DEFAULT_STYLE_URL = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const STYLE_TIMEOUT_MS = 4000;

export interface BaseStyle {
  style: StyleSpecification | string;
  offline: boolean;
}

export const OFFLINE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    corse: { type: 'geojson', data: CORSE_OUTLINE },
  },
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

/** Teste le style en ligne ; bascule sur `OFFLINE_STYLE` en cas d'échec ou de délai dépassé. */
export async function resolveBaseStyle(
  url: string = import.meta.env.VITE_MAP_STYLE_URL || DEFAULT_STYLE_URL,
): Promise<BaseStyle> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { style: OFFLINE_STYLE, offline: true };
  }
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(STYLE_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { style: (await response.json()) as StyleSpecification, offline: false };
  } catch {
    return { style: OFFLINE_STYLE, offline: true };
  }
}
