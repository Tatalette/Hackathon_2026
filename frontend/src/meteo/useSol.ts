/**
 * Altitude du sol sous la météo 3D (textes flottants, panneaux, filets de vent), lue une fois sur les
 * tuiles du MNT couvrant la grille météo : mêmes tuiles et même cache que le relief de la carte.
 */
import { useQuery } from '@tanstack/react-query';
import { createElevationSampler, type ElevationSampler } from '../map/terrain/elevationSampler';
import type { MeteoGrille } from '../types/api';
import type { LonLat } from '../utils/terrain';

export function useSol(g: MeteoGrille | undefined, enabled: boolean): ElevationSampler | null {
  const q = useQuery({
    queryKey: ['meteo', 'sol', g?.lats[0], g?.lons[0], g?.lats.length, g?.lons.length],
    // Un point par maille de 0,1° : toutes les tuiles de l'emprise sont chargées.
    queryFn: () =>
      createElevationSampler(
        (g as MeteoGrille).lats.flatMap((lat) =>
          (g as MeteoGrille).lons.map((lon): LonLat => [lon, lat]),
        ),
      ),
    enabled: enabled && g !== undefined,
    staleTime: Infinity,
    retry: 1,
  });
  return enabled ? (q.data ?? null) : null;
}
