/**
 * Lecture de l'altitude en un point à partir des tuiles du MNT (mêmes tuiles et même cache que
 * le fond de carte, via `maplibre-contour`).
 */
import { demSource } from '../basemaps/demSource';
import { lonLatToTilePixel, type LonLat } from '../../utils/terrain';

/** Zoom des tuiles lues : ≈ 115 m par pixel en Corse, largement assez fin pour l'affichage. */
const SAMPLE_ZOOM = 10;

export type ElevationSampler = (lon: number, lat: number) => number;

interface Tile {
  width: number;
  height: number;
  data: Float32Array;
}

/**
 * Charge les tuiles couvrant `points`, puis renvoie une fonction synchrone qui donne l'altitude
 * (m) par interpolation bilinéaire. Un point hors des tuiles chargées renvoie 0.
 */
export async function createElevationSampler(points: LonLat[]): Promise<ElevationSampler> {
  const keys = new Set(
    points.map(([lon, lat]) => {
      const { x, y } = lonLatToTilePixel(lon, lat, SAMPLE_ZOOM);
      return `${x}/${y}`;
    }),
  );

  const tiles = new Map<string, Tile>();
  await Promise.all(
    [...keys].map(async (key) => {
      const [x, y] = key.split('/').map(Number) as [number, number];
      tiles.set(key, await demSource.getDemTile(SAMPLE_ZOOM, x, y));
    }),
  );

  return (lon, lat) => {
    const { x, y, px, py } = lonLatToTilePixel(lon, lat, SAMPLE_ZOOM);
    const tile = tiles.get(`${x}/${y}`);
    return tile ? bilinear(tile, px * (tile.width / 256), py * (tile.height / 256)) : 0;
  };
}

function bilinear(tile: Tile, fx: number, fy: number): number {
  const at = (ix: number, iy: number) => {
    const cx = Math.min(Math.max(ix, 0), tile.width - 1);
    const cy = Math.min(Math.max(iy, 0), tile.height - 1);
    return tile.data[cy * tile.width + cx] ?? 0;
  };
  const x0 = Math.floor(fx - 0.5);
  const y0 = Math.floor(fy - 0.5);
  const tx = fx - 0.5 - x0;
  const ty = fy - 0.5 - y0;
  const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
  const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
  return top * (1 - ty) + bottom * ty;
}
