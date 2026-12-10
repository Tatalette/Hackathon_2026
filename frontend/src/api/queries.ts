/**
 * Hooks TanStack Query. Les données de référence (config, topologie) ne changent pas pendant
 * une session : elles sont mises en cache sans expiration.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { IsoDateTime } from '../types/api';
import { api } from './endpoints';

export const queryKeys = {
  uiConfig: ['config', 'ui'] as const,
  network: ['network'] as const,
  timelineRange: ['timeline', 'range'] as const,
  networkState: (datetime: IsoDateTime | null) => ['network', 'state', datetime] as const,
};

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
