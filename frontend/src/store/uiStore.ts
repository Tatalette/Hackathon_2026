/**
 * État d'interface (pas de données métier : celles-ci viennent du backend via TanStack Query).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type BaseMapId, DEFAULT_BASEMAP } from '../map/basemaps';
import type { ColorMode } from '../map/colorModes';
import { EXAGGERATION } from '../map/terrain/terrain3d';
import type { IsoDateTime } from '../types/api';
import { CORSE_BOUNDS } from '../utils/geo';

export type LayerKey = 'lignes' | 'postes' | 'noms' | 'villes' | 'sommets';

export const LAYER_LABELS: Record<LayerKey, string> = {
  lignes: 'Lignes',
  postes: 'Postes',
  noms: 'Noms des postes',
  villes: 'Villes',
  sommets: 'Sommets',
};

export type ViewMode = '2d' | '3d';

/** Onglet de la timeline : choix d'une date précise, ou défilement continu (timelapse). */
export type TimelineMode = 'date' | 'timelapse';

/** Position libre de la timeline dans la zone carte (px) ; `width` nul : largeur automatique. */
export interface WindowGeometry {
  left: number;
  top: number;
  width: number | null;
}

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
  timelineCollapsed: boolean;
  setTimelineCollapsed: (collapsed: boolean) => void;
  timelineMode: TimelineMode;
  setTimelineMode: (mode: TimelineMode) => void;
  /** `null` : timeline ancrée en bas de la carte (position par défaut). */
  timelineGeometry: WindowGeometry | null;
  setTimelineGeometry: (geometry: WindowGeometry | null) => void;

  /** Ligne sélectionnée (clic dans la liste ou sur la carte) : mise en évidence durable. */
  selectedLigne: string | null;
  /** Ligne survolée dans la liste : mise en évidence temporaire sur la carte. */
  hoveredLigne: string | null;
  selectLigne: (id: string | null) => void;
  hoverLigne: (id: string | null) => void;

  /** Demande de cadrage de la carte ; `nonce` permet de recadrer deux fois sur la même emprise. */
  focusRequest: {
    bounds: [[number, number], [number, number]];
    nonce: number;
    /** Retour à la vue de départ (île entière, mêmes marges qu'à l'ouverture). */
    initiale?: boolean;
  } | null;
  focusOn: (bounds: [[number, number], [number, number]]) => void;
  /** Recadre la carte comme à l'ouverture. */
  revenirVueInitiale: () => void;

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
  /** Interface masquée (œil de l'en-tête) : seule la timeline reste sur la carte. Non retenu. */
  interfaceMasquee: boolean;
  setInterfaceMasquee: (masquee: boolean) => void;
  /** Filtre posé par le chat : seuls ces lignes et postes restent sur la carte. Non retenu. */
  filtre: { lignes: string[]; postes: string[] } | null;
  setFiltre: (filtre: { lignes: string[]; postes: string[] } | null) => void;
}

/** Réglages retenus d'une visite à l'autre (voir `partialize`). */
type PersistedUi = Pick<
  UiState,
  'timelineCollapsed' | 'timelineMode' | 'timelineGeometry' | 'courantOpen' | 'widgetsOpen'
>;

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
      timelineCollapsed: false,
      setTimelineCollapsed: (timelineCollapsed) => set({ timelineCollapsed }),
      timelineMode: 'date',
      setTimelineMode: (timelineMode) => set({ timelineMode }),
      timelineGeometry: null,
      setTimelineGeometry: (timelineGeometry) => set({ timelineGeometry }),

      selectedLigne: null,
      hoveredLigne: null,
      selectLigne: (selectedLigne) => set({ selectedLigne }),
      hoverLigne: (hoveredLigne) => set({ hoveredLigne }),

      focusRequest: null,
      focusOn: (bounds) =>
        set((state) => ({ focusRequest: { bounds, nonce: (state.focusRequest?.nonce ?? 0) + 1 } })),
      revenirVueInitiale: () =>
        set((state) => ({
          focusRequest: {
            bounds: CORSE_BOUNDS,
            nonce: (state.focusRequest?.nonce ?? 0) + 1,
            initiale: true,
          },
        })),

      colorMode: 'etat',
      setColorMode: (colorMode) => set({ colorMode }),
      highlighted: [],
      setHighlighted: (highlighted) => set({ highlighted }),
      courantOpen: true,
      setCourantOpen: (courantOpen) => set({ courantOpen }),
      widgetsOpen: true,
      setWidgetsOpen: (widgetsOpen) => set({ widgetsOpen }),
      interfaceMasquee: false,
      setInterfaceMasquee: (interfaceMasquee) => set({ interfaceMasquee }),
      filtre: null,
      setFiltre: (filtre) => set({ filtre }),
    }),
    {
      // Seules la disposition de la timeline et l'ouverture des panneaux sont retenues.
      name: 'htb-corse-ui',
      // v1 : mise en page plein écran ; une position de timeline enregistrée avant ne
      // correspond plus (elle passerait sous les widgets), on la remet ancrée en bas.
      version: 1,
      migrate: (persisted) => ({
        ...(persisted as PersistedUi),
        timelineGeometry: null,
      }),
      partialize: (state) => ({
        timelineCollapsed: state.timelineCollapsed,
        timelineMode: state.timelineMode,
        timelineGeometry: state.timelineGeometry,
        courantOpen: state.courantOpen,
        widgetsOpen: state.widgetsOpen,
      }),
    },
  ),
);
