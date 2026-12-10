/**
 * Modèle numérique de terrain (MNT) partagé par les fonds de carte.
 *
 * Tuiles d'altitude « Terrarium » (AWS Open Data, sans clé). `maplibre-contour` calcule les
 * courbes de niveau dans le navigateur à partir de ces mêmes tuiles, mises en cache une seule fois.
 */
import {
  addProtocol,
  type RasterDEMSourceSpecification,
  type VectorSourceSpecification,
} from 'maplibre-gl';
import mlcontour from 'maplibre-contour';

export const DEM_TILES_URL =
  import.meta.env.VITE_DEM_TILES_URL ||
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export const DEM_ATTRIBUTION =
  'Relief : <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a> (Mapzen, AWS Open Data)';

const DEM_MAXZOOM = 12;

export const demSource = new mlcontour.DemSource({
  url: DEM_TILES_URL,
  encoding: 'terrarium',
  maxzoom: DEM_MAXZOOM,
  worker: true,
});
demSource.setupMaplibre({ addProtocol });

/** Source `raster-dem` (ombrage, teinte hypsométrique) partageant le cache du MNT. */
export const demRasterSource: RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: [demSource.sharedDemProtocolUrl],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: DEM_MAXZOOM,
  attribution: DEM_ATTRIBUTION,
};

/** Identifiant de la source utilisée par `map.setTerrain` en 3D. */
export const TERRAIN_SOURCE_ID = 'relief-3d';

/**
 * Source dédiée au terrain 3D. MapLibre recommande de ne pas réutiliser pour le terrain la source
 * de l'ombrage ; elle partage néanmoins le cache des tuiles.
 */
export const terrainSource: RasterDEMSourceSpecification = { ...demRasterSource };

/** Source vectorielle des courbes de niveau : [mineure, majeure] en mètres selon le zoom. */
export const contourSource: VectorSourceSpecification = {
  type: 'vector',
  tiles: [
    demSource.contourProtocolUrl({
      multiplier: 1,
      thresholds: { 7: [200, 1000], 9: [100, 500], 11: [50, 250], 13: [20, 100] },
      elevationKey: 'ele',
      levelKey: 'level',
      contourLayer: 'contours',
    }),
  ],
  maxzoom: 15,
};

/**
 * Vérifie que les tuiles d'altitude sont joignables (une tuile couvrant la Corse au zoom 7).
 * En cas d'échec, l'application bascule sur le fond hors ligne.
 */
export async function isDemReachable(timeoutMs = 4000): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const probe = DEM_TILES_URL.replace('{z}', '7').replace('{x}', '67').replace('{y}', '47');
  try {
    const response = await fetch(probe, { signal: AbortSignal.timeout(timeoutMs) });
    return response.ok;
  } catch {
    return false;
  }
}
