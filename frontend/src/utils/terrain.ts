/**
 * Fonctions géométriques pures utilisées pour poser le réseau sur le relief en 3D.
 */

export type LonLat = [number, number];
export type LonLatAlt = [number, number, number];

/** Rayon terrestre moyen (km). */
const EARTH_RADIUS_KM = 6371;

/** Position d'un point dans la grille de tuiles Web Mercator : tuile + pixel fractionnaire. */
export interface TilePixel {
  x: number;
  y: number;
  /** Pixel dans la tuile, 0 ≤ px < tileSize (fractionnaire). */
  px: number;
  py: number;
}

/** Convertit une longitude/latitude en tuile + pixel au zoom `z` (schéma XYZ). */
export function lonLatToTilePixel(lon: number, lat: number, z: number, tileSize = 256): TilePixel {
  const n = 2 ** z;
  const worldX = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const worldY = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const x = Math.floor(worldX);
  const y = Math.floor(worldY);
  return { x, y, px: (worldX - x) * tileSize, py: (worldY - y) * tileSize };
}

/** Distance approximative entre deux points (km), suffisante à l'échelle de la Corse. */
export function distanceKm([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): number {
  const meanLat = (((lat1 + lat2) / 2) * Math.PI) / 180;
  const dx = (((lon2 - lon1) * Math.PI) / 180) * Math.cos(meanLat);
  const dy = ((lat2 - lat1) * Math.PI) / 180;
  return Math.sqrt(dx * dx + dy * dy) * EARTH_RADIUS_KM;
}

/**
 * Ajoute des points intermédiaires pour qu'aucun segment ne dépasse `maxStepKm`.
 * Les sommets d'origine sont conservés.
 */
export function densifyPath(path: LonLat[], maxStepKm: number): LonLat[] {
  if (path.length < 2) return [...path];
  const out: LonLat[] = [path[0] as LonLat];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as LonLat;
    const b = path[i] as LonLat;
    const steps = Math.max(1, Math.ceil(distanceKm(a, b) / maxStepKm));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * Altitude d'affichage en 3D : altitude réelle (la mer est ramenée à 0) multipliée par
 * l'exagération du relief, plus une garde pour que les objets restent au-dessus du sol.
 */
export function displayAltitude(elevationM: number, exaggeration: number, clearanceM: number) {
  return (Math.max(elevationM, 0) + clearanceM) * exaggeration;
}
