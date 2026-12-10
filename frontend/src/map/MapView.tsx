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
import type { LayersList } from '@deck.gl/core';
import { CORSE_BOUNDS, CORSE_FIT_PADDING, CORSE_MAX_BOUNDS } from '../utils/geo';
import { resolveBaseStyle } from './baseStyle';

interface MapViewProps {
  layers: LayersList;
  /** Prévient le parent si l'on a basculé sur le fond hors ligne. */
  onOfflineChange?: (offline: boolean) => void;
}

export function MapView({ layers, onOfflineChange }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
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
        fitBoundsOptions: { padding: CORSE_FIT_PADDING },
        maxBounds: CORSE_MAX_BOUNDS,
        dragRotate: false,
        attributionControl: { compact: true },
        canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
      });
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right');

      const overlay = new MapboxOverlay({ interleaved: true, layers: [] });
      map.addControl(overlay);
      overlayRef.current = overlay;
      setReady(true);
    });

    return () => {
      cancelled = true;
      overlayRef.current = null;
      map?.remove();
    };
    // onOfflineChange est volontairement ignoré : la carte ne doit être créée qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mise à jour des couches à chaque changement de données ou de visibilité.
  useEffect(() => {
    if (ready) overlayRef.current?.setProps({ layers });
  }, [layers, ready]);

  return <div ref={containerRef} className="map-container" aria-label="Carte du réseau HTB" />;
}
