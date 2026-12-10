/**
 * Carte MapLibre + deck.gl (via MapboxOverlay en mode entrelacé).
 *
 * La carte est créée une seule fois ; ensuite on met à jour séparément :
 *  - le style du fond (changement de fond) ;
 *  - la vue 2D / 3D (terrain en relief, inclinaison, rotation) et l'exagération du relief ;
 *  - les couches deck.gl, l'infobulle et le clic ;
 *  - le cadrage demandé par l'interface (clic sur une ligne de la liste).
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Map as MapLibreMap, NavigationControl, ScaleControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay, type MapboxOverlayProps } from '@deck.gl/mapbox';
import { Layer, type LayersList, type PickingInfo } from '@deck.gl/core';
import { TripsLayer } from '@deck.gl/geo-layers';
import { PathLayer, ScatterplotLayer } from '@deck.gl/layers';
import { useUiStore, type ContextMenuState, type ViewMode } from '../store/uiStore';
import { CORSE_BOUNDS, CORSE_FIT_PADDING, CORSE_MAX_BOUNDS } from '../utils/geo';
import { type BaseMapId, styleFor, TERRAIN_SOURCE_ID } from './basemaps';
import {
  type EtiquettesVisibles,
  empreinte,
  etiquettesVisibles,
  filtrerEtiquettes,
} from './desencombrer';
import { ID_LIGNES, ID_LIGNES_HALO } from './layers/lignesLayer';
import { ID_PICTOS } from './layers/pictosLayer';
import type { LigneFeature } from '../types/api';
import { CAMERA_3D, MAX_PITCH } from './terrain/terrain3d';
import { eviterEnvoisDemInutiles } from './basemaps/demUploads';
import { type DayNight, FULL_DAY, applyDayNight } from './dayNight';

interface MapViewProps {
  layers: LayersList;
  baseMap: BaseMapId;
  /** Vrai si les tuiles de relief sont injoignables : on affiche alors le fond hors ligne. */
  offline: boolean;
  viewMode: ViewMode;
  exaggeration: number;
  getTooltip?: MapboxOverlayProps['getTooltip'];
  /** Clic sur la carte ; `info.object` est nul si l'on a cliqué dans le vide. */
  onPick?: (info: PickingInfo) => void;
  /** Place occupée à gauche et à droite par les widgets flottants (px), exclue des cadrages. */
  insets?: Insets;
  /** Apparition en toile : rejouée à chaque changement de `cle`, pendant `fin` ms. */
  apparition?: { cle: string; fin: number } | null;
  /** Obscurité du fond de carte (cycle jour / nuit) ; le réseau reste toujours lisible. */
  dayNight?: DayNight;
  /** Clic droit sur la carte (mode simulation) ; sans ce gestionnaire, menu natif inchangé. */
  onContextMenu?: (e: MapContextMenu) => void;
  /** Clic gauche : point de la carte et poste visé (outils du mode simulation). */
  onMapClick?: (e: { lngLat: [number, number]; poste: string | null }) => void;
  /** Position de la souris sur la carte, `null` quand elle la quitte. */
  onPointerMove?: (lngLat: [number, number] | null) => void;
}

/** Clic droit : position à l'écran, point de la carte et élément du réseau visé. */
export interface MapContextMenu {
  /** Coordonnées dans la fenêtre (pour placer le menu). */
  x: number;
  y: number;
  lngLat: [number, number];
  poste: string | null;
  ligne: string | null;
}

const moinsDeMouvement = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/**
 * Couches pendant l'apparition en toile, à l'heure `t` : la couche tissée remplace les lignes
 * (et leur halo) et n'en montre que la part atteinte. Seuls `visible` et l'heure changent : ni
 * tracé ni rendu React à recalculer, d'où une animation fluide. `t` nul : couches telles quelles.
 */
function aLHeure(layers: LayersList, t: number | null): LayersList {
  if (t === null) return layers;
  const lignes = layers.find((l) => l instanceof Layer && l.id === ID_LIGNES);
  const lignesVisibles = lignes instanceof Layer ? lignes.props.visible : true;
  return layers.map((l) => {
    if (l instanceof TripsLayer) return l.clone({ currentTime: t, visible: lignesVisibles });
    if (l instanceof Layer && (l.id === ID_LIGNES || l.id === ID_LIGNES_HALO)) {
      return l.clone({ visible: false });
    }
    return l;
  });
}

const CAMERA_TRANSITION_MS = 1200;
/** Hauteur réservée en bas pour la timeline flottante, pour que l'île ne passe pas dessous. */
const TIMELINE_RESERVED_PX = 200;
export interface Insets {
  left: number;
  right: number;
}
const NO_INSETS: Insets = { left: 0, right: 0 };

/** Cadrage de l'île entière, timeline et widgets compris. */
function corsePadding(insets: Insets) {
  return {
    top: CORSE_FIT_PADDING,
    left: CORSE_FIT_PADDING + insets.left,
    right: CORSE_FIT_PADDING + insets.right,
    bottom: CORSE_FIT_PADDING + TIMELINE_RESERVED_PX,
  };
}
/** Cadrage sur un élément choisi dans la liste : marges, zoom maximal, durée d'animation. */
const FOCUS_PADDING_PX = 80;
const FOCUS_MAX_ZOOM = 10.5;
const FOCUS_DURATION_MS = 700;
/**
 * Tolérance (px) du survol et du clic : la souris doit être sur l'élément lui-même, pas
 * dans une zone élargie autour.
 */
const PICKING_RADIUS_PX = 2;
/**
 * Sortie d'une liaison : la surbrillance s'éteint après ce délai (ms). Un léger écart en
 * suivant un trait de 3 px ne la fait pas clignoter, sans élargir la zone qui la déclenche.
 */
const SORTIE_SURVOL_MS = 150;
/** Au-delà de ce déplacement (px), un clic droit est un glisser (rotation 3D), pas un menu. */
const CONTEXT_DRAG_TOLERANCE_PX = 4;

export function MapView({
  layers,
  baseMap,
  offline,
  viewMode,
  exaggeration,
  getTooltip,
  onPick,
  insets = NO_INSETS,
  apparition = null,
  dayNight = FULL_DAY,
  onContextMenu,
  onMapClick,
  onPointerMove,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const echelleRef = useRef<ScaleControl | null>(null);
  const sortieSurvolRef = useRef<number | null>(null);
  const focusRequest = useUiStore((s) => s.focusRequest);
  // Heure de l'apparition en toile (ms) ; `null` : réseau complet. Lue à chaque image, hors React.
  const heureRef = useRef<number | null>(null);
  const layersRef = useRef(layers);
  // Étiquettes gardées pour la vue actuelle (les autres chevauchent une plus importante).
  const etiquettesRef = useRef<{ visibles: EtiquettesVisibles; empreinte: string } | null>(null);

  /** Couches à dessiner : heure de l'apparition en toile, puis tri des étiquettes. */
  const composer = () =>
    filtrerEtiquettes(
      aLHeure(layersRef.current, heureRef.current),
      etiquettesRef.current?.visibles ?? null,
    );
  /** Refait le tri des étiquettes ; vrai si la sélection a changé. */
  const trierEtiquettes = (): boolean => {
    const map = mapRef.current;
    if (!map) return false;
    const visibles = etiquettesVisibles(layersRef.current, map);
    const e = empreinte(visibles);
    if (e === etiquettesRef.current?.empreinte) return false;
    etiquettesRef.current = { visibles, empreinte: e };
    return true;
  };
  // Ces fonctions ne lisent que des refs : celles du premier rendu restent valables.
  const trierRef = useRef({ trierEtiquettes, composer });
  const hoveredRef = useRef<PickingInfo | null>(null) as MutableRefObject<PickingInfo | null>;

  // Dernières valeurs connues, lues par les gestionnaires d'événements MapLibre.
  const terrainRef = useRef({ viewMode, exaggeration, offline });
  const insetsRef = useRef(insets);
  const dayNightRef = useRef(dayNight);
  const pointerRef = useRef({ onContextMenu, onMapClick, onPointerMove });
  useEffect(() => {
    terrainRef.current = { viewMode, exaggeration, offline };
    insetsRef.current = insets;
    dayNightRef.current = dayNight;
    pointerRef.current = { onContextMenu, onMapClick, onPointerMove };
  });

  // Création unique de la carte, avec le fond demandé au premier rendu.
  const initialStyle = useRef(styleFor(baseMap, offline));
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: initialStyle.current,
      bounds: CORSE_BOUNDS,
      fitBoundsOptions: { padding: corsePadding(insetsRef.current) },
      maxBounds: CORSE_MAX_BOUNDS,
      maxPitch: MAX_PITCH,
      attributionControl: { compact: true },
      // Sans `preserveDrawingBuffer` : l'image n'est pas recopiée à chaque rendu.
      canvasContextAttributes: { antialias: true },
    });
    // La boussole remet le nord en haut (et la carte à plat) d'un clic.
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    const echelle = new ScaleControl({ unit: 'metric' });
    map.addControl(echelle, 'bottom-right');
    echelleRef.current = echelle;
    setEchelleActive(map, echelle, terrainRef.current.viewMode !== '3d');

    // Un changement de style efface le terrain : on le réapplique une fois le style chargé.
    map.on('style.load', () => applyTerrain(map, terrainRef.current));
    // Idem pour les voiles jour / nuit, et deck.gl peut ré-insérer ses couches par-dessus.
    map.on('styledata', () => applyDayNight(map, dayNightRef.current));

    // Tolérance de survol : sans elle, l'infobulle clignote dans les trous des lignes en
    // pointillés et dès que la souris quitte d'un pixel un trait de 3 px.
    const overlay = new MapboxOverlay({
      interleaved: true,
      layers: [],
      pickingRadius: PICKING_RADIUS_PX,
    });
    map.addControl(overlay);
    eviterEnvoisDemInutiles(map);
    mapRef.current = map;
    overlayRef.current = overlay;
    setRotationEnabled(map, false);

    // Tri des étiquettes pendant les déplacements, au plus une fois par image ; la carte n'est
    // mise à jour que si la sélection change.
    let image = 0;
    const retrier = () => {
      if (image) return;
      image = requestAnimationFrame(() => {
        image = 0;
        const { trierEtiquettes, composer } = trierRef.current;
        if (trierEtiquettes()) overlay.setProps({ layers: composer() });
      });
    };
    map.on('move', retrier);
    map.on('moveend', retrier);
    map.on('resize', retrier);

    // Clic droit : on cherche le poste (en priorité) ou la ligne sous la souris. Un clic droit
    // glissé (rotation en 3D) n'ouvre pas de menu.
    let appuiDroit: { x: number; y: number } | null = null;
    map.on('mousedown', (e) => {
      if (e.originalEvent.button === 2) appuiDroit = { x: e.point.x, y: e.point.y };
    });
    map.on('contextmenu', (e) => {
      const handler = pointerRef.current.onContextMenu;
      if (!handler) return;
      e.preventDefault();
      e.originalEvent.preventDefault();
      const glisse =
        appuiDroit !== null &&
        Math.hypot(e.point.x - appuiDroit.x, e.point.y - appuiDroit.y) > CONTEXT_DRAG_TOLERANCE_PX;
      appuiDroit = null;
      if (glisse) return;
      const viser = (layerId: string) =>
        overlay.pickObject({
          x: e.point.x,
          y: e.point.y,
          radius: PICKING_RADIUS_PX,
          layerIds: [layerId],
        })?.object as { properties?: { id?: string } } | undefined;
      const poste = viser('postes')?.properties?.id ?? null;
      const ligne = poste ? null : (viser(ID_LIGNES)?.properties?.id ?? null);
      handler({
        x: e.originalEvent.clientX,
        y: e.originalEvent.clientY,
        lngLat: [e.lngLat.lng, e.lngLat.lat],
        poste,
        ligne,
      });
    });
    // Clic gauche pour les outils de simulation (poser, relier). Géré ici et non par l'overlay :
    // deck.gl ignore le clic quand les données changent sous la souris (poste déplacé).
    map.on('click', (e) => {
      const handler = pointerRef.current.onMapClick;
      if (!handler) return;
      const picked = overlay.pickObject({
        x: e.point.x,
        y: e.point.y,
        radius: PICKING_RADIUS_PX,
        layerIds: ['postes'],
      })?.object as { properties?: { id?: string } } | undefined;
      handler({ lngLat: [e.lngLat.lng, e.lngLat.lat], poste: picked?.properties?.id ?? null });
    });
    map.on('mousemove', (e) => pointerRef.current.onPointerMove?.([e.lngLat.lng, e.lngLat.lat]));
    map.getCanvas().addEventListener('mouseleave', () => pointerRef.current.onPointerMove?.(null));

    return () => {
      cancelAnimationFrame(image);
      overlayRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Changement de fond : on remplace le style ; deck.gl ré-insère ses couches de lui-même.
  const appliedStyle = useRef<string>(`${baseMap}:${offline}`);
  useEffect(() => {
    const key = `${baseMap}:${offline}`;
    if (key === appliedStyle.current) return;
    appliedStyle.current = key;
    // diff: false — le style change entièrement (sources comprises), inutile de calculer un diff.
    mapRef.current?.setStyle(styleFor(baseMap, offline), { diff: false });
  }, [baseMap, offline]);

  // Bascule 2D / 3D : terrain, rotation à la souris et caméra.
  const appliedMode = useRef<ViewMode>(viewMode);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedMode.current === viewMode) return;
    appliedMode.current = viewMode;
    const is3d = viewMode === '3d';
    applyTerrain(map, terrainRef.current);
    setRotationEnabled(map, is3d);
    setEchelleActive(map, echelleRef.current, !is3d);
    // En vue inclinée, la limite de navigation inclut l'horizon et forcerait un dézoom : on la
    // lève en 3D et on la rétablit en 2D.
    map.setMaxBounds(is3d ? null : CORSE_MAX_BOUNDS);
    if (is3d) {
      map.easeTo({ ...CAMERA_3D, duration: CAMERA_TRANSITION_MS });
    } else {
      // Retour à plat : on recadre l'île entière, nord en haut.
      map.fitBounds(CORSE_BOUNDS, {
        padding: corsePadding(insetsRef.current),
        pitch: 0,
        bearing: 0,
        duration: CAMERA_TRANSITION_MS,
      });
    }
  }, [viewMode]);

  // Exagération du relief.
  useEffect(() => {
    if (mapRef.current) applyTerrain(mapRef.current, terrainRef.current);
  }, [exaggeration]);

  // Cycle jour / nuit : obscurité du fond selon la hauteur du soleil à la date affichée.
  useEffect(() => {
    if (mapRef.current) applyDayNight(mapRef.current, dayNight);
  }, [dayNight]);

  // Mode tracé de ligne : suivi de la souris et preview visuelle.
  const lineDrawing = useUiStore((s) => s.lineDrawing);
  const [previewPath, setPreviewPath] = useState<[number, number][] | null>(null);

  useEffect(() => {
    if (!lineDrawing) {
      setPreviewPath(null);
      return;
    }
    const el = containerRef.current;
    const map = mapRef.current;
    if (!el || !map) return;
    const canvas = map.getCanvas();
    if (canvas) canvas.style.cursor = 'crosshair';
    let rafId: number;
    const handler = (e: MouseEvent) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const ll = map.unproject([e.offsetX, e.offsetY]);
        setPreviewPath([
          [lineDrawing.fromLon, lineDrawing.fromLat],
          [ll.lng, ll.lat],
        ]);
      });
    };
    el.addEventListener('mousemove', handler);
    return () => {
      el.removeEventListener('mousemove', handler);
      cancelAnimationFrame(rafId);
      if (canvas) canvas.style.cursor = '';
      setPreviewPath(null);
    };
  }, [lineDrawing]);

  // Couches, infobulle et clic, à chaque changement de données, de visibilité ou de relief.
  useEffect(() => {
    const allLayers: LayersList = [...layers];
    if (previewPath) {
      allLayers.push(
        new PathLayer({
          id: 'drawing-preview-line',
          data: [{ path: previewPath }],
          getPath: (d: { path: [number, number][] }) => d.path,
          getColor: [21, 101, 192, 180],
          getWidth: 3,
          widthUnits: 'pixels' as const,
          capRounded: true,
        }),
        new ScatterplotLayer({
          id: 'drawing-preview-start',
          data: [{ position: previewPath[0] }],
          getPosition: (d: { position: [number, number] }) => d.position,
          getRadius: 7,
          radiusUnits: 'pixels' as const,
          getFillColor: [21, 101, 192, 220],
          stroked: true,
          getLineColor: [255, 255, 255, 230],
          getLineWidth: 2,
          lineWidthUnits: 'pixels' as const,
        }),
      );
    }
    layersRef.current = allLayers;
    trierEtiquettes();
    overlayRef.current?.setProps({
      layers: composer(),
      getTooltip,
      onClick: (info) => {
        closeContextMenu();
        onPick?.(info);
      },
      onHover: (info) => {
        hoveredRef.current = info.object ? info : null;
        // Survol d'une liaison (tracé ou pictogramme) : surbrillance, postes et nom affichés.
        const surLigne = info.layer?.id === ID_LIGNES || info.layer?.id === ID_PICTOS;
        const ligne = surLigne && info.object ? (info.object as LigneFeature).properties.id : null;
        const ui = useUiStore.getState();
        if (sortieSurvolRef.current !== null) {
          clearTimeout(sortieSurvolRef.current);
          sortieSurvolRef.current = null;
        }
        if (ligne === null && ui.hoveredLigne !== null) {
          sortieSurvolRef.current = window.setTimeout(() => {
            sortieSurvolRef.current = null;
            useUiStore.getState().hoverLigne(null);
          }, SORTIE_SURVOL_MS);
        } else if (ui.hoveredLigne !== ligne) {
          ui.hoverLigne(ligne);
        }
      },
      // Curseur posé par deck.gl à chaque image : main seulement sur un élément (ligne, poste…),
      // « attraper » ailleurs, croix pendant le tracé d'une ligne.
      getCursor: ({ isDragging, isHovering }) =>
        lineDrawing ? 'crosshair' : isDragging ? 'grabbing' : isHovering ? 'pointer' : 'grab',
    });
  }, [layers, getTooltip, onPick, previewPath, lineDrawing]);

  // Apparition en toile : à chaque image, seule l'heure des couches tissées avance.
  const cleApparition = apparition?.cle ?? null;
  const finApparition = apparition?.fin ?? 0;
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!cleApparition || !overlay || moinsDeMouvement()) return;
    let image = 0;
    let depart: number | null = null;
    const dessiner = (t: number | null) => {
      heureRef.current = t;
      overlay.setProps({ layers: trierRef.current.composer() });
    };
    // Rien de tracé avant la première image (pas d'éclair du réseau complet).
    dessiner(0);
    const avancer = (maintenant: number) => {
      depart ??= maintenant;
      const t = maintenant - depart;
      if (t >= finApparition) {
        dessiner(null);
        return;
      }
      dessiner(t);
      image = requestAnimationFrame(avancer);
    };
    image = requestAnimationFrame(avancer);
    return () => {
      cancelAnimationFrame(image);
      heureRef.current = null;
    };
  }, [cleApparition, finApparition]);

  // Cadrage demandé depuis l'interface (clic sur une ligne de la liste, réponse du chat), ou
  // retour à la vue de départ (« Effacer le filtre »).
  useEffect(() => {
    if (!focusRequest) return;
    const map = mapRef.current;
    if (!map) return;
    if (focusRequest.initiale) {
      if (terrainRef.current.viewMode === '3d') {
        map.easeTo({ ...CAMERA_3D, duration: CAMERA_TRANSITION_MS });
      } else {
        map.fitBounds(CORSE_BOUNDS, {
          padding: corsePadding(insetsRef.current),
          pitch: 0,
          bearing: 0,
          duration: CAMERA_TRANSITION_MS,
        });
      }
      return;
    }
    map.fitBounds(focusRequest.bounds, {
      padding: {
        top: FOCUS_PADDING_PX,
        left: FOCUS_PADDING_PX + insetsRef.current.left,
        right: FOCUS_PADDING_PX + insetsRef.current.right,
        bottom: FOCUS_PADDING_PX + TIMELINE_RESERVED_PX,
      },
      maxZoom: FOCUS_MAX_ZOOM,
      duration: FOCUS_DURATION_MS,
    });
  }, [focusRequest]);

  // Clic droit : menu contextuel avec coordonnées et éléments sous le curseur.
  const openContextMenu = useUiStore((s) => s.openContextMenu);
  const closeContextMenu = useUiStore((s) => s.closeContextMenu);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: MouseEvent) => {
      e.preventDefault();
      const map = mapRef.current;
      if (!map) return;
      closeContextMenu();
      const lngLat = map.unproject([e.offsetX, e.offsetY]);
      let target: ContextMenuState['target'] = null;
      const hovered = hoveredRef.current;
      if (hovered?.object && hovered.layer) {
        const obj = hovered.object as Record<string, unknown>;
        const id =
          ((obj.properties as Record<string, unknown>)?.id as string) ??
          ((obj as Record<string, unknown>).id as string) ??
          '';
        target = { layerId: hovered.layer.id, id, data: obj };
      }
      openContextMenu({
        screenX: e.clientX,
        screenY: e.clientY,
        lat: lngLat.lat,
        lon: lngLat.lng,
        target,
      });
    };
    el.addEventListener('contextmenu', handler);
    return () => el.removeEventListener('contextmenu', handler);
  }, [openContextMenu, closeContextMenu]);

  return <div ref={containerRef} className="map-container" aria-label="Carte du réseau HTB" />;
}

/** Active le terrain en 3D (si le style fournit la source de relief), le retire sinon. */
function applyTerrain(
  map: MapLibreMap,
  {
    viewMode,
    exaggeration,
    offline,
  }: { viewMode: ViewMode; exaggeration: number; offline: boolean },
) {
  if (!map.isStyleLoaded() && !map.getSource(TERRAIN_SOURCE_ID)) return;
  const wanted = viewMode === '3d' && !offline && map.getSource(TERRAIN_SOURCE_ID) !== undefined;
  map.setTerrain(wanted ? { source: TERRAIN_SOURCE_ID, exaggeration } : null);
}

/**
 * Échelle seulement en 2D. Vue inclinée, elle ne veut rien dire (la distance par pixel varie
 * du premier plan à l'horizon), et avec le relief chaque calcul relit l'altitude sur le GPU
 * (readPixels), à chaque image du mouvement : la bascule 2D / 3D saccadait.
 */
function setEchelleActive(map: MapLibreMap, echelle: ScaleControl | null, active: boolean) {
  const interne = echelle as unknown as { _onMove?: () => void; _container?: HTMLElement } | null;
  const maj = interne?._onMove;
  if (!maj) return;
  map.off('move', maj);
  if (active) map.on('move', maj);
  if (interne._container) interne._container.style.display = active ? '' : 'none';
}

/** En 2D la carte reste orientée au nord et à plat ; en 3D clic droit + glisser fait pivoter. */
function setRotationEnabled(map: MapLibreMap, enabled: boolean) {
  if (enabled) {
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
    map.touchPitch.enable();
  } else {
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.touchPitch.disable();
  }
}
