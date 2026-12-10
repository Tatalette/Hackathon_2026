/**
 * Relief à transmettre aux couches : `value` est non nul seulement en 3D, avec relief disponible
 * et altitudes calculées. Tant que le calcul tourne, les couches restent posées à plat.
 */
import { useMemo } from 'react';
import type { NetworkGeoJson } from '../../types/api';
import { useUiStore } from '../../store/uiStore';
import type { Terrain3D } from './terrain3d';
import { useTerrainProfile } from './useTerrainProfile';

export function useTerrain3D(network: NetworkGeoJson | undefined, offline: boolean) {
  const viewMode = useUiStore((s) => s.viewMode);
  const exaggeration = useUiStore((s) => s.exaggeration);
  const enabled = viewMode === '3d' && !offline;
  // Altitudes calculées dès le chargement, en 2D : la bascule en 3D est alors immédiate, sans
  // réseau d'abord posé à plat puis relevé quand le calcul se termine.
  const profile = useTerrainProfile(network, !offline);

  const value = useMemo<Terrain3D | null>(
    () => (enabled && profile.data ? { profile: profile.data, exaggeration } : null),
    [enabled, profile.data, exaggeration],
  );
  return { value, loading: enabled && profile.isFetching };
}
