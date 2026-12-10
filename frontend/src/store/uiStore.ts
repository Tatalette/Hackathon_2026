/**
 * État d'interface (pas de données métier : celles-ci viennent du backend via TanStack Query).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type BaseMapId, DEFAULT_BASEMAP } from '../map/basemaps';
import type { ColorMode } from '../map/colorModes';
import { EXAGGERATION } from '../map/terrain/terrain3d';
import type { IsoDateTime } from '../types/api';

export type LayerKey = 'lignes' | 'postes' | 'noms' | 'villes' | 'sommets';

export const LAYER_LABELS: Record<LayerKey, string> = {
  lignes: 'Lignes',
  postes: 'Postes',
  noms: 'Noms des postes',
  villes: 'Villes',
  sommets: 'Sommets',
};

export type ViewMode = '2d' | '3d';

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

  /** Date-heure consultée sur la timeline ; `null` tant que la période n'est pas connue. */
  datetime: IsoDateTime | null;
  setDatetime: (datetime: IsoDateTime) => void;

  /** Ligne sélectionnée (clic dans la liste ou sur la carte) : mise en évidence durable. */
  selectedLigne: string | null;
  /** Ligne survolée dans la liste : mise en évidence temporaire sur la carte. */
  hoveredLigne: string | null;
  selectLigne: (id: string | null) => void;
  hoverLigne: (id: string | null) => void;

  /** Demande de cadrage de la carte ; `nonce` permet de recadrer deux fois sur la même emprise. */
  focusRequest: { bounds: [[number, number], [number, number]]; nonce: number } | null;
  focusOn: (bounds: [[number, number], [number, number]]) => void;

  /** Couleur des lignes : état (défaut), niveau de tension ou rafale prévue. */
  colorMode: ColorMode;
  setColorMode: (mode: ColorMode) => void;
  /** Lignes mises en avant par l'assistant Courant (halo). */
  highlighted: string[];
  setHighlighted: (ids: string[]) => void;
  /** Panneau de l'assistant Courant ouvert. */
  courantOpen: boolean;
  setCourantOpen: (open: boolean) => void;
  /** Widgets de gauche (vue, fond, couches, légende, état des lignes) affichés sur la carte. */
  widgetsOpen: boolean;
  setWidgetsOpen: (open: boolean) => void;
  /** Cycle jour / nuit : le fond de carte s'assombrit selon la hauteur du soleil. */
  dayNight: boolean;
  setDayNight: (on: boolean) => void;
  /** Interface masquée (œil de l'en-tête) : seule la timeline reste sur la carte. Non retenu. */
  interfaceMasquee: boolean;
  setInterfaceMasquee: (masquee: boolean) => void;
}

/** Réglages retenus d'une visite à l'autre (voir `partialize`). */
type PersistedUi = Pick<UiState, 'courantOpen' | 'widgetsOpen' | 'dayNight'>;

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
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

      datetime: null,
      setDatetime: (datetime) => set({ datetime }),

      selectedLigne: null,
      hoveredLigne: null,
      selectLigne: (selectedLigne) => set({ selectedLigne }),
      hoverLigne: (hoveredLigne) => set({ hoveredLigne }),

      focusRequest: null,
      focusOn: (bounds) =>
        set((state) => ({ focusRequest: { bounds, nonce: (state.focusRequest?.nonce ?? 0) + 1 } })),

      colorMode: 'etat',
      setColorMode: (colorMode) => set({ colorMode }),
      highlighted: [],
      setHighlighted: (highlighted) => set({ highlighted }),
      courantOpen: true,
      setCourantOpen: (courantOpen) => set({ courantOpen }),
      widgetsOpen: true,
      setWidgetsOpen: (widgetsOpen) => set({ widgetsOpen }),
      dayNight: true,
      setDayNight: (dayNight) => set({ dayNight }),
      interfaceMasquee: false,
      setInterfaceMasquee: (interfaceMasquee) => set({ interfaceMasquee }),
    }),
    {
      // Seuls l'ouverture des panneaux et le cycle jour / nuit sont retenus.
      name: 'htb-corse-ui',
      // v2 : la timeline n'est plus une fenêtre ; on oublie sa disposition enregistrée
      // (position, réduction, onglet) et on ne garde que l'ouverture des panneaux.
      version: 2,
      migrate: (persisted) => {
        const { courantOpen, widgetsOpen, dayNight } = (persisted ?? {}) as Partial<PersistedUi>;
        return {
          ...(courantOpen === undefined ? {} : { courantOpen }),
          ...(widgetsOpen === undefined ? {} : { widgetsOpen }),
          ...(dayNight === undefined ? {} : { dayNight }),
        };
      },
      partialize: (state) => ({
        courantOpen: state.courantOpen,
        widgetsOpen: state.widgetsOpen,
        dayNight: state.dayNight,
      }),
    },
  ),
);
