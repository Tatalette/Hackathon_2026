/**
 * Hooks TanStack Query. Les données de référence (config, topologie) ne changent pas pendant
 * une session : elles sont mises en cache sans expiration.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from './endpoints';

export const queryKeys = {
  uiConfig: ['config', 'ui'] as const,
  network: ['network'] as const,
  timelineRange: ['timeline', 'range'] as const,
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
