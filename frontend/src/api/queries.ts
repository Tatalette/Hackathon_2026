/**
 * Hooks TanStack Query. Les données de référence (config, topologie) ne changent pas pendant
 * une session : elles sont mises en cache sans expiration.
 */
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import type { IsoDateTime } from '../types/api';
import { api } from './endpoints';

export const queryKeys = {
  uiConfig: ['config', 'ui'] as const,
  network: ['network'] as const,
  timelineRange: ['timeline', 'range'] as const,
  networkState: (datetime: IsoDateTime | null) => ['network', 'state', datetime] as const,
  rafales: ['meteo', 'grille', 'prevision', 'wind_gusts_10m'] as const,
  htaGeometrie: ['hta', 'geometrie'] as const,
  groupesElectrogenes: ['hta', 'groupes-electrogenes'] as const,
};

/** Rafales prévues (km/h) : utilisé par la carte et par l'assistant Courant. */
export const VARIABLE_RAFALES = 'wind_gusts_10m';
/** La prévision est recalculée côté serveur toutes les heures environ. */
const PREVISION_STALE_MS = 30 * 60 * 1000;

export const rafalesQuery = queryOptions({
  queryKey: queryKeys.rafales,
  queryFn: ({ signal }) => api.getMeteoGrille('prevision', [VARIABLE_RAFALES], signal),
  staleTime: PREVISION_STALE_MS,
});

/** Grille des rafales, chargée seulement quand elle sert (`enabled`). */
export function useRafalesGrille(enabled: boolean) {
  return useQuery({ ...rafalesQuery, enabled });
}

export function useUiConfig() {
  return useQuery({
    queryKey: queryKeys.uiConfig,
    queryFn: ({ signal }) => api.getUiConfig(signal),
    staleTime: Infinity,
  });
}

export function useNetwork() {
  return useQuery({
    queryKey: queryKeys.network,
    queryFn: ({ signal }) => api.getNetwork(signal),
    staleTime: Infinity,
  });
}

export function useTimelineRange() {
  return useQuery({
    queryKey: queryKeys.timelineRange,
    queryFn: ({ signal }) => api.getTimelineRange(signal),
    staleTime: Infinity,
  });
}

/**
 * État du réseau à une date-heure. Les séries sont figées : une date déjà vue n'est jamais
 * redemandée. Pendant le chargement d'une nouvelle date, l'état précédent reste affiché
 * (`keepPreviousData`) pour éviter que la carte ne clignote quand on fait glisser la timeline.
 */
export function useNetworkState(datetime: IsoDateTime | null) {
  return useQuery({
    queryKey: queryKeys.networkState(datetime),
    queryFn: ({ signal }) => api.getNetworkState(datetime as IsoDateTime, signal),
    enabled: datetime !== null,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}

export function useHtaGeometrie() {
  return useQuery({
    queryKey: queryKeys.htaGeometrie,
    queryFn: ({ signal }) => api.getHtaGeometrie(signal),
    staleTime: Infinity,
  });
}

export function useGroupesElectrogenes() {
  return useQuery({
    queryKey: queryKeys.groupesElectrogenes,
    queryFn: ({ signal }) => api.getGroupesElectrogenes(signal),
    staleTime: 5 * 60 * 1000,
  });
}
