/**
 * Altitudes du réseau et des repères, calculées une fois (dès le chargement, pour la 3D).
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { NetworkGeoJson } from '../../types/api';
import { densifyPath, type LonLat, type LonLatAlt } from '../../utils/terrain';
import { splitNetwork } from '../../utils/network';
import { type Place, SOMMETS, VILLES } from '../places';
import { createElevationSampler } from './elevationSampler';

/** Pas d'échantillonnage le long des lignes, pour qu'elles épousent le relief. */
const LINE_STEP_KM = 0.25;

/** Altitudes brutes (m), avant exagération. */
export interface TerrainProfile {
  postes: Map<string, number>;
  lignes: Map<string, LonLatAlt[]>;
  places: Map<string, number>;
}

async function computeProfile(network: NetworkGeoJson): Promise<TerrainProfile> {
  const { postes, lignes } = splitNetwork(network);
  const places: Place[] = [...VILLES, ...SOMMETS];

  const densePaths = lignes.map(
    (l) =>
      [l.properties.id, densifyPath(l.geometry.coordinates as LonLat[], LINE_STEP_KM)] as const,
  );
  const allPoints: LonLat[] = [
    ...postes.map((p) => p.geometry.coordinates as LonLat),
    ...places.map((p): LonLat => [p.lon, p.lat]),
    ...densePaths.flatMap(([, path]) => path),
  ];
  const elevation = await createElevationSampler(allPoints);

  return {
    postes: new Map(
      postes.map((p) => {
        const [lon, lat] = p.geometry.coordinates as LonLat;
        return [p.properties.id, elevation(lon, lat)];
      }),
    ),
    lignes: new Map(
      densePaths.map(([id, path]) => [
        id,
        path.map(([lon, lat]): LonLatAlt => [lon, lat, elevation(lon, lat)]),
      ]),
    ),
    places: new Map(places.map((p) => [p.name, elevation(p.lon, p.lat)])),
  };
}

/** `enabled` : vrai quand le relief est disponible. Le résultat est gardé en cache. */
export function useTerrainProfile(network: NetworkGeoJson | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['terrain-profile', network],
    queryFn: () => computeProfile(network as NetworkGeoJson),
    enabled: enabled && network !== undefined,
    staleTime: Infinity,
    retry: 1,
    // Réseau modifié (simulation) : on garde les altitudes précédentes pendant le recalcul.
    placeholderData: keepPreviousData,
  });
}
