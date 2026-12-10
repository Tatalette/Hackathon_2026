/**
 * État d'interface (pas de données métier : celles-ci viennent du backend via TanStack Query).
 */
import { create } from 'zustand';

export type LayerKey = 'lignes' | 'postes' | 'noms';

export const LAYER_LABELS: Record<LayerKey, string> = {
  lignes: 'Lignes',
  postes: 'Postes',
  noms: 'Noms des postes',
};

interface UiState {
  visibleLayers: Record<LayerKey, boolean>;
  toggleLayer: (key: LayerKey) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  visibleLayers: { lignes: true, postes: true, noms: true },
  toggleLayer: (key) =>
    set((state) => ({
      visibleLayers: { ...state.visibleLayers, [key]: !state.visibleLayers[key] },
    })),
}));
