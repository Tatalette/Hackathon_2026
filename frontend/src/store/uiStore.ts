/**
 * État d'interface (pas de données métier : celles-ci viennent du backend via TanStack Query).
 */
import { create } from 'zustand';
import { type BaseMapId, DEFAULT_BASEMAP } from '../map/basemaps';
import { EXAGGERATION } from '../map/terrain/terrain3d';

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
  /** Vue à plat (2D) ou maquette en relief inclinable (3D). */
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  /** Exagération verticale du relief en 3D. */
  exaggeration: number;
  setExaggeration: (value: number) => void;
}

export type ViewMode = '2d' | '3d';

export const useUiStore = create<UiState>()((set) => ({
  visibleLayers: { lignes: true, postes: true, noms: true, villes: true, sommets: false },
  toggleLayer: (key) =>
    set((state) => ({
      visibleLayers: { ...state.visibleLayers, [key]: !state.visibleLayers[key] },
    })),
  baseMap: DEFAULT_BASEMAP,
  setBaseMap: (baseMap) => set({ baseMap }),
  viewMode: '2d',
  setViewMode: (viewMode) => set({ viewMode }),
  exaggeration: EXAGGERATION.default,
  setExaggeration: (exaggeration) => set({ exaggeration }),
}));
