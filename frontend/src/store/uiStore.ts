/**
 * État d'interface (pas de données métier : celles-ci viennent du backend via TanStack Query).
 */
import { create } from 'zustand';
import type { Daltonisme } from '../utils/daltonisme';
import { persist } from 'zustand/middleware';
import { type BaseMapId, DEFAULT_BASEMAP } from '../map/basemaps';
import type { ColorMode } from '../map/colorModes';
import { EXAGGERATION } from '../map/terrain/terrain3d';
import type { IsoDateTime } from '../types/api';
import { CORSE_BOUNDS } from '../utils/geo';

export type LayerKey =
  'lignes' | 'postes' | 'noms' | 'villes' | 'communes' | 'sommets' | 'lignesHta' | 'groupesElec';

export const LAYER_LABELS: Record<LayerKey, string> = {
  lignes: 'Lignes HTB',
  postes: 'Postes',
  noms: 'Noms des postes',
  villes: 'Villes',
  communes: 'Communes',
  sommets: 'Sommets',
  lignesHta: 'Lignes HTA',
  groupesElec: 'Groupes élec.',
};

export type ViewMode = '2d' | '3d';

export type CreationType = 'groupe' | 'poste' | 'ligneHtb' | 'ligneHta';

export interface ContextMenuState {
  screenX: number;
  screenY: number;
  lat: number;
  lon: number;
  target: { layerId: string; id: string; data: unknown } | null;
}

export interface CreationModalState {
  type: CreationType;
  lat: number;
  lon: number;
  fromLat?: number;
  fromLon?: number;
  fromId?: string;
}

export interface LineDrawingState {
  type: 'htb' | 'hta';
  fromLat: number;
  fromLon: number;
  fromId: string;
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
  /** Cycle jour / nuit : le fond de carte s'assombrit selon la hauteur du soleil. */
  dayNight: boolean;
  setDayNight: (on: boolean) => void;
  /** Mode daltonien : palette de la carte et de la légende. */
  daltonisme: Daltonisme;
  setDaltonisme: (mode: Daltonisme) => void;
  /** Interface masquée (œil de l'en-tête) : seule la timeline reste sur la carte. Non retenu. */
  interfaceMasquee: boolean;
  setInterfaceMasquee: (masquee: boolean) => void;
  /** Filtre posé par le chat : seuls ces lignes et postes restent sur la carte. Non retenu. */
  filtre: { lignes: string[]; postes: string[] } | null;
  setFiltre: (filtre: { lignes: string[]; postes: string[] } | null) => void;
  /** Widgets de gauche dépliés, par identifiant (absent = valeur par défaut du widget). */
  panneauxOuverts: Record<string, boolean>;
  setPanneauOuvert: (id: string, ouvert: boolean) => void;

  /** Menu contextuel (clic droit sur la carte). */
  contextMenu: ContextMenuState | null;
  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;

  /** Modale de création (poste, ligne, groupe). */
  creationModal: CreationModalState | null;
  openCreationModal: (modal: CreationModalState) => void;
  closeCreationModal: () => void;

  /** Mode tracé de ligne : clic sur un poste puis clic pour finir. */
  lineDrawing: LineDrawingState | null;
  startLineDrawing: (drawing: LineDrawingState) => void;
  cancelLineDrawing: () => void;
}

/** Réglages retenus d'une visite à l'autre (voir `partialize`). */
type PersistedUi = Pick<
  UiState,
  'courantOpen' | 'widgetsOpen' | 'dayNight' | 'panneauxOuverts' | 'daltonisme'
>;

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      visibleLayers: {
        lignes: true,
        postes: true,
        noms: true,
        villes: true,
        communes: true,
        sommets: false,
        lignesHta: true,
        groupesElec: true,
      },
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
      dayNight: true,
      setDayNight: (dayNight) => set({ dayNight }),
      daltonisme: 'aucun',
      setDaltonisme: (daltonisme) => set({ daltonisme }),
      interfaceMasquee: false,
      setInterfaceMasquee: (interfaceMasquee) => set({ interfaceMasquee }),
      filtre: null,
      setFiltre: (filtre) => set({ filtre }),
      panneauxOuverts: {},
      setPanneauOuvert: (id, ouvert) =>
        set((state) => ({ panneauxOuverts: { ...state.panneauxOuverts, [id]: ouvert } })),

      contextMenu: null,
      openContextMenu: (contextMenu) => set({ contextMenu }),
      closeContextMenu: () => set({ contextMenu: null }),

      creationModal: null,
      openCreationModal: (creationModal) => set({ creationModal, contextMenu: null }),
      closeCreationModal: () => set({ creationModal: null, lineDrawing: null }),

      lineDrawing: null,
      startLineDrawing: (lineDrawing) => set({ lineDrawing, contextMenu: null }),
      cancelLineDrawing: () => set({ lineDrawing: null }),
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
        panneauxOuverts: state.panneauxOuverts,
        daltonisme: state.daltonisme,
      }),
    },
  ),
);
