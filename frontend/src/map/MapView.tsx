/**
 * Carte MapLibre + deck.gl (via MapboxOverlay en mode entrelacé).
 *
 * La carte est créée une seule fois ; ensuite on met à jour séparément :
 *  - le style du fond (changement de fond) ;
 *  - la vue 2D / 3D (terrain en relief, inclinaison, rotation) et l'exagération du relief ;
 *  - les couches deck.gl, l'infobulle et le clic ;
 *  - le cadrage demandé par l'interface (clic sur une ligne de la liste).
 * `preserveDrawingBuffer` est activé pour l'export PNG (fond + couches dans le même canvas).
 */
import { useEffect, useRef } from 'react';
import { Map as MapLibreMap, NavigationControl, ScaleControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay, type MapboxOverlayProps } from '@deck.gl/mapbox';
import type { LayersList, PickingInfo } from '@deck.gl/core';
import { useUiStore, type ViewMode } from '../store/uiStore';
import { CORSE_BOUNDS, CORSE_FIT_PADDING, CORSE_MAX_BOUNDS } from '../utils/geo';
import { type BaseMapId, styleFor, TERRAIN_SOURCE_ID } from './basemaps';
import { CAMERA_3D, MAX_PITCH } from './terrain/terrain3d';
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
  /** Obscurité du fond de carte (cycle jour / nuit) ; le réseau reste toujours lisible. */
  dayNight?: DayNight;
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
/** Distance (px) à laquelle une ligne ou un poste réagit au survol et au clic. */
const PICKING_RADIUS_PX = 8;

export function MapView({
  layers,
  baseMap,
  offline,
  viewMode,
  exaggeration,
  getTooltip,
  onPick,
  insets = NO_INSETS,
  dayNight = FULL_DAY,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const focusRequest = useUiStore((s) => s.focusRequest);

  // Dernières valeurs connues, lues par les gestionnaires d'événements MapLibre.
  const terrainRef = useRef({ viewMode, exaggeration, offline });
  const insetsRef = useRef(insets);
  const dayNightRef = useRef(dayNight);
  useEffect(() => {
    terrainRef.current = { viewMode, exaggeration, offline };
    insetsRef.current = insets;
    dayNightRef.current = dayNight;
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
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    // La boussole remet le nord en haut (et la carte à plat) d'un clic.
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right');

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
    mapRef.current = map;
    overlayRef.current = overlay;
    setRotationEnabled(map, false);

    return () => {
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

  // Couches, infobulle et clic, à chaque changement de données, de visibilité ou de relief.
  useEffect(() => {
    overlayRef.current?.setProps({
      layers,
      getTooltip,
      onClick: (info) => onPick?.(info),
      // Curseur « main » au survol d'un élément cliquable.
      onHover: (info) => {
        const canvas = mapRef.current?.getCanvas();
        if (canvas) canvas.style.cursor = info.object ? 'pointer' : '';
      },
    });
  }, [layers, getTooltip, onPick]);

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
