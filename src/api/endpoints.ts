/**
 * Une fonction par endpoint du backend. Aucune logique : seulement le chemin et le type de réponse.
 */
import type { NetworkGeoJson, TimelineRange, UiConfig } from '../types/api';
import { apiRequest } from './client';

export const api = {
  getUiConfig: (signal?: AbortSignal) => apiRequest<UiConfig>('/config/ui', { signal }),
  getNetwork: (signal?: AbortSignal) => apiRequest<NetworkGeoJson>('/network', { signal }),
  getTimelineRange: (signal?: AbortSignal) =>
    apiRequest<TimelineRange>('/timeline/range', { signal }),
};
