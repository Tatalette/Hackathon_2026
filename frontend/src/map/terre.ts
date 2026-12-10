/**
 * Où est la terre ? Sert à ne tracer le quadrillage du mode simulation que sur la mer.
 * Masque précis à partir du modèle de terrain (altitude > 0), chargé une fois ; en attendant, ou
 * hors connexion, contour simplifié de la Corse.
 */
import { CORSE_OUTLINE } from './basemaps/corseOutline';
import { createElevationSampler } from './terrain/elevationSampler';

export interface Terre {
  /** Zone `[ouest, sud, est, nord]` hors de laquelle tout est mer. */
  zone: [number, number, number, number];
  estTerre: (lon: number, lat: number) => boolean;
}

/** La Corse et ses abords immédiats. */
const ZONE: Terre['zone'] = [8.4, 41.3, 9.75, 43.1];
/** Écart entre les points qui désignent les tuiles de terrain à charger (degrés). */
const MAILLE_TUILES = 0.05;

/** Contour simplifié de la Corse (précision ≈ 1 km) : disponible tout de suite. */
export const TERRE_CONTOUR: Terre = {
  zone: ZONE,
  estTerre: (lon, lat) => dansPolygone(lon, lat, CORSE_OUTLINE.geometry.coordinates[0] ?? []),
};

let chargement: Promise<Terre> | null = null;

/** Masque d'après le terrain (≈ 150 m) ; contour simplifié si les tuiles sont injoignables. */
export function chargerTerre(): Promise<Terre> {
  chargement ??= (async (): Promise<Terre> => {
    const points: [number, number][] = [];
    for (let lon = ZONE[0]; lon <= ZONE[2] + 1e-9; lon += MAILLE_TUILES) {
      for (let lat = ZONE[1]; lat <= ZONE[3] + 1e-9; lat += MAILLE_TUILES) points.push([lon, lat]);
    }
    const altitude = await createElevationSampler(points);
    return { zone: ZONE, estTerre: (lon, lat) => altitude(lon, lat) > 0 };
  })().catch(() => TERRE_CONTOUR);
  return chargement;
}

/** Point dans un polygone (lancer de rayon). */
function dansPolygone(x: number, y: number, anneau: number[][]): boolean {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi = 0, yi = 0] = anneau[i] ?? [];
    const [xj = 0, yj = 0] = anneau[j] ?? [];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
