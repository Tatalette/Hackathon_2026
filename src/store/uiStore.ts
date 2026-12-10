/**
 * État d'interface (pas de données métier : celles-ci viennent du backend via TanStack Query).
 */
import { create } from 'zustand';
import { type BaseMapId, DEFAULT_BASEMAP } from '../map/basemaps';

export type LayerKey = 'lignes' | 'postes' | 'noms' | 'villes' | 'sommets';

export const LAYER_LABELS: Record<LayerKey, string> = {
  lignes: 'Lignes',
  postes: 'Postes',
  noms: 'Noms des postes',
  villes: 'Villes',
  sommets: 'Sommets',
};

interface UiState {
  visibleLayers: Record<LayerKey, boolean>;
  toggleLayer: (key: LayerKey) => void;
  baseMap: BaseMapId;
  setBaseMap: (id: BaseMapId) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  visibleLayers: { lignes: true, postes: true, noms: true, villes: true, sommets: false },
  toggleLayer: (key) =>
    set((state) => ({
      visibleLayers: { ...state.visibleLayers, [key]: !state.visibleLayers[key] },
    })),
  baseMap: DEFAULT_BASEMAP,
  setBaseMap: (baseMap) => set({ baseMap }),
}));
