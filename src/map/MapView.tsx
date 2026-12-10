/**
 * Carte MapLibre + deck.gl (via MapboxOverlay en mode entrelacé).
 *
 * La carte est créée une seule fois ; ensuite seuls le style du fond (au changement de fond)
 * et les couches deck.gl sont mis à jour. `preserveDrawingBuffer` est activé pour l'export PNG
 * (fond + couches dans le même canvas grâce au mode entrelacé).
 */
import { useEffect, useRef } from 'react';
import { Map as MapLibreMap, NavigationControl, ScaleControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay } from '@deck.gl/mapbox';
import type { LayersList } from '@deck.gl/core';
import { CORSE_BOUNDS, CORSE_FIT_PADDING, CORSE_MAX_BOUNDS } from '../utils/geo';
import { type BaseMapId, styleFor } from './basemaps';

interface MapViewProps {
  layers: LayersList;
  baseMap: BaseMapId;
  /** Vrai si les tuiles de relief sont injoignables : on affiche alors le fond hors ligne. */
  offline: boolean;
}

export function MapView({ layers, baseMap, offline }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);

  // Création unique de la carte, avec le fond demandé au premier rendu.
  const initialStyle = useRef(styleFor(baseMap, offline));
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: initialStyle.current,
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
    mapRef.current = map;
    overlayRef.current = overlay;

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
    mapRef.current?.setStyle(styleFor(baseMap, offline));
  }, [baseMap, offline]);

  // Mise à jour des couches à chaque changement de données ou de visibilité.
  useEffect(() => {
    overlayRef.current?.setProps({ layers });
  }, [layers]);

  return <div ref={containerRef} className="map-container" aria-label="Carte du réseau HTB" />;
}
