/**
 * Une fonction par endpoint du backend. Aucune logique : seulement le chemin et le type de réponse.
 */
import type {
  IsoDateTime,
  MeteoGrille,
  NetworkGeoJson,
  NetworkState,
  SourceMeteo,
  TimelineRange,
  UiConfig,
} from '../types/api';
import { apiRequest } from './client';

export const api = {
  getUiConfig: (signal?: AbortSignal) => apiRequest<UiConfig>('/config/ui', { signal }),
  getNetwork: (signal?: AbortSignal) => apiRequest<NetworkGeoJson>('/network', { signal }),
  getNetworkState: (datetime: IsoDateTime, signal?: AbortSignal) =>
    apiRequest<NetworkState>(`/network/state?datetime=${encodeURIComponent(datetime)}`, {
      signal,
    }),
  getTimelineRange: (signal?: AbortSignal) =>
    apiRequest<TimelineRange>('/timeline/range', { signal }),
  getMeteoGrille: (source: SourceMeteo, variables: string[], signal?: AbortSignal) =>
    apiRequest<MeteoGrille>(
      `/meteo/grille?source=${source}&variables=${encodeURIComponent(variables.join(','))}`,
      { signal },
    ),
};
