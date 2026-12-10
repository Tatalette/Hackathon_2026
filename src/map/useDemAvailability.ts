import { useQuery } from '@tanstack/react-query';
import { isDemReachable } from './basemaps';

/**
 * Teste une fois par session si les tuiles de relief sont joignables.
 * `offline` vaut `undefined` tant que le test n'a pas répondu.
 */
export function useDemAvailability() {
  const query = useQuery({
    queryKey: ['basemap', 'dem-reachable'],
    queryFn: () => isDemReachable(),
    staleTime: Infinity,
    retry: false,
  });
  return { offline: query.data === undefined ? undefined : !query.data };
}
