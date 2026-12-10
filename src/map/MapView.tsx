/**
 * Carte MapLibre + deck.gl (via MapboxOverlay en mode entrelacé).
 *
 * La carte est créée une seule fois ; seules les couches deck.gl changent ensuite.
 * `preserveDrawingBuffer` est activé dès maintenant pour l'export PNG (fond + couches
 * dans le même canvas grâce au mode entrelacé).
 */
import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl, ScaleControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay } from '@deck.gl/mapbox';
import type { LayersList, PickingInfo } from '@deck.gl/core';
import type { MapboxOverlayProps } from '@deck.gl/mapbox';
import { useUiStore } from '../store/uiStore';
import { CORSE_BOUNDS, CORSE_FIT_PADDING, CORSE_MAX_BOUNDS } from '../utils/geo';
import { resolveBaseStyle } from './baseStyle';

/** Hauteur réservée en bas pour la timeline flottante, pour que l'île ne passe pas dessous. */
const TIMELINE_RESERVED_PX = 150;

interface MapViewProps {
  layers: LayersList;
  /** Prévient le parent si l'on a basculé sur le fond hors ligne. */
  onOfflineChange?: (offline: boolean) => void;
  getTooltip?: MapboxOverlayProps['getTooltip'];
  /** Clic sur la carte ; `info.object` est nul si l'on a cliqué dans le vide. */
  onPick?: (info: PickingInfo) => void;
}

/** Cadrage sur un élément choisi dans la liste : marges, zoom maximal, durée d'animation. */
const FOCUS_PADDING_PX = 80;
/** Distance (px) à laquelle une ligne ou un poste réagit au survol et au clic. */
const PICKING_RADIUS_PX = 8;
const FOCUS_MAX_ZOOM = 10.5;
const FOCUS_DURATION_MS = 700;

export function MapView({ layers, onOfflineChange, getTooltip, onPick }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const focusRequest = useUiStore((s) => s.focusRequest);
  const [ready, setReady] = useState(false);

  // Création unique de la carte.
  useEffect(() => {
    let map: MapLibreMap | null = null;
    let cancelled = false;

    void resolveBaseStyle().then(({ style, offline }) => {
      if (cancelled || !containerRef.current) return;
      onOfflineChange?.(offline);

      map = new MapLibreMap({
        container: containerRef.current,
        style,
        bounds: CORSE_BOUNDS,
        fitBoundsOptions: {
          padding: {
            top: CORSE_FIT_PADDING,
            left: CORSE_FIT_PADDING,
            right: CORSE_FIT_PADDING,
            bottom: CORSE_FIT_PADDING + TIMELINE_RESERVED_PX,
          },
        },
        maxBounds: CORSE_MAX_BOUNDS,
        dragRotate: false,
        attributionControl: { compact: true },
        canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
      });
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right');

      // Tolérance de survol : sans elle, l'infobulle clignote dans les trous des lignes en
      // pointillés et dès que la souris quitte d'un pixel un trait de 3 px.
      const overlay = new MapboxOverlay({
        interleaved: true,
        layers: [],
        pickingRadius: PICKING_RADIUS_PX,
      });
      map.addControl(overlay);
      overlayRef.current = overlay;
      mapRef.current = map;
      setReady(true);
    });

    return () => {
      cancelled = true;
      overlayRef.current = null;
      mapRef.current = null;
      map?.remove();
    };
    // onOfflineChange est volontairement ignoré : la carte ne doit être créée qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mise à jour des couches à chaque changement de données ou de visibilité.
  useEffect(() => {
    if (!ready) return;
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
  }, [layers, getTooltip, onPick, ready]);

  // Cadrage demandé depuis l'interface (clic sur une ligne de la liste).
  useEffect(() => {
    if (!ready || !focusRequest) return;
    mapRef.current?.fitBounds(focusRequest.bounds, {
      padding: {
        top: FOCUS_PADDING_PX,
        left: FOCUS_PADDING_PX,
        right: FOCUS_PADDING_PX,
        bottom: FOCUS_PADDING_PX + TIMELINE_RESERVED_PX,
      },
      maxZoom: FOCUS_MAX_ZOOM,
      duration: FOCUS_DURATION_MS,
    });
  }, [focusRequest, ready]);

  return <div ref={containerRef} className="map-container" aria-label="Carte du réseau HTB" />;
}
