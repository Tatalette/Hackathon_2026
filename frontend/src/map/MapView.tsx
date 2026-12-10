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
import { Layer, type LayersList, type PickingInfo } from '@deck.gl/core';
import { TripsLayer } from '@deck.gl/geo-layers';
import { useUiStore, type ViewMode } from '../store/uiStore';
import { CORSE_BOUNDS, CORSE_FIT_PADDING, CORSE_MAX_BOUNDS } from '../utils/geo';
import { type BaseMapId, styleFor, TERRAIN_SOURCE_ID } from './basemaps';
import {
  type EtiquettesVisibles,
  empreinte,
  etiquettesVisibles,
  filtrerEtiquettes,
} from './desencombrer';
import { ID_LIGNES, ID_LIGNES_HALO } from './layers/lignesLayer';
import { type Grille, creerGrille, grilleValable, pasGrille } from './layers/grilleLayer';
import { TERRE_CONTOUR, type Terre, chargerTerre } from './terre';
import { CAMERA_3D, MAX_PITCH } from './terrain/terrain3d';
import { type DayNight, FULL_DAY, applyDayNight } from './dayNight';
import { enregistrerCarte } from './capture';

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
  /** Glisser-déposer d'un poste au clic gauche maintenu (mode simulation, sans outil actif). */
  /** `debut` : premier déplacement du geste (pour l'historique « Annuler »). */
  onPosteDrag?: (id: string, lngLat: [number, number], debut: boolean) => void;
  /** Quadrillage bleu « blueprint » sous le réseau (mode simulation). */
  grille?: boolean;
  /** Carte modifiable (mode simulation) : curseur flèche, main sur les postes déplaçables. */
  editable?: boolean;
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
  groupe: string | null;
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
/** Distance (px) à laquelle une ligne ou un poste réagit au survol et au clic. */
const PICKING_RADIUS_PX = 8;
/** Au-delà de ce déplacement (px), un clic droit est un glisser (rotation 3D), pas un menu. */
const CONTEXT_DRAG_TOLERANCE_PX = 4;
/** Rayon de sélection d'un groupe électrogène au clic droit (px). */
const GROUPE_PICK_RADIUS_PX = 3;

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
  onPosteDrag,
  editable = false,
  grille = false,
  onPointerMove,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const focusRequest = useUiStore((s) => s.focusRequest);
  // Heure de l'apparition en toile (ms) ; `null` : réseau complet. Lue à chaque image, hors React.
  const heureRef = useRef<number | null>(null);
  const layersRef = useRef(layers);
  // Étiquettes gardées pour la vue actuelle (les autres chevauchent une plus importante).
  const etiquettesRef = useRef<{ visibles: EtiquettesVisibles; empreinte: string } | null>(null);

  /** Couches à dessiner : heure de l'apparition en toile, puis tri des étiquettes. */
  // Quadrillage du mode simulation, recréé seulement quand le pas ou la zone couverte change.
  // La grille évite la terre : contour simplifié d'abord, masque du terrain dès qu'il est chargé.
  const grilleRef = useRef<{ active: boolean; grille: Grille | null; terre: Terre }>({
    active: grille,
    grille: null,
    terre: TERRE_CONTOUR,
  });
  const composer = () => {
    const couches = filtrerEtiquettes(
      aLHeure(layersRef.current, heureRef.current),
      etiquettesRef.current?.visibles ?? null,
    );
    const g = grilleRef.current;
    return g.active && g.grille ? [g.grille.layer, ...couches] : couches;
  };
  /** Met la grille à jour pour la vue actuelle ; vrai si elle a changé. */
  const majGrille = (): boolean => {
    const map = mapRef.current;
    const g = grilleRef.current;
    if (!map || !g.active) return false;
    const b = map.getBounds();
    const vue: Grille['zone'] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const pas = pasGrille(map.getZoom());
    if (grilleValable(g.grille, pas, vue)) return false;
    g.grille = creerGrille(pas, vue, g.terre);
    return true;
  };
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
  const trierRef = useRef({ trierEtiquettes, composer, majGrille });

  // Dernières valeurs connues, lues par les gestionnaires d'événements MapLibre.
  const terrainRef = useRef({ viewMode, exaggeration, offline });
  const insetsRef = useRef(insets);
  const dayNightRef = useRef(dayNight);
  const pointerRef = useRef({ onContextMenu, onMapClick, onPosteDrag, onPointerMove, editable });
  // Poste en cours de glisser-déposer, et couche survolée (`null` : rien sous la souris).
  const glisseRef = useRef<string | null>(null);
  const survolRef = useRef<string | null>(null);
  /**
   * Curseur de la carte. deck.gl l'impose à chaque image (`getCursor`), on le calcule donc ici :
   * main sur un élément cliquable ; carte modifiable : flèche dans le vide, main ouverte sur un
   * poste (déplaçable), fermée pendant le glisser, doigt sur une ligne.
   */
  const curseurRef = useRef((isDragging: boolean): string => {
    if (glisseRef.current) return 'grabbing';
    const survol = survolRef.current;
    if (!pointerRef.current.editable) return survol ? 'pointer' : isDragging ? 'grabbing' : 'grab';
    if (survol === 'postes') return 'grab';
    return survol ? 'pointer' : 'default';
  });
  useEffect(() => {
    terrainRef.current = { viewMode, exaggeration, offline };
    insetsRef.current = insets;
    dayNightRef.current = dayNight;
    pointerRef.current = { onContextMenu, onMapClick, onPosteDrag, onPointerMove, editable };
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
    enregistrerCarte(map);
    setRotationEnabled(map, false);

    // Tri des étiquettes pendant les déplacements, au plus une fois par image ; la carte n'est
    // mise à jour que si la sélection change.
    let image = 0;
    const retrier = () => {
      if (image) return;
      image = requestAnimationFrame(() => {
        image = 0;
        const { trierEtiquettes, composer, majGrille } = trierRef.current;
        const grilleChangee = majGrille();
        if (trierEtiquettes() || grilleChangee) overlay.setProps({ layers: composer() });
      });
    };
    map.on('move', retrier);
    map.on('moveend', retrier);
    map.on('resize', retrier);

    // Clic droit : on cherche le poste (en priorité) ou la ligne sous la souris. Un clic droit
    // glissé (rotation en 3D) n'ouvre pas de menu.
    let appuiDroit: { x: number; y: number } | null = null;
    // Un simple clic sur un poste ne crée pas d'étape d'historique : seulement s'il bouge.
    let dejaDeplace = false;
    map.on('mousedown', (e) => {
      if (e.originalEvent.button === 2) appuiDroit = { x: e.point.x, y: e.point.y };
      // Clic gauche maintenu sur un poste (simulation) : on le déplace au lieu de la carte.
      if (e.originalEvent.button !== 0 || !pointerRef.current.onPosteDrag) return;
      const poste = (
        overlay.pickObject({
          x: e.point.x,
          y: e.point.y,
          radius: PICKING_RADIUS_PX,
          layerIds: ['postes'],
        })?.object as { properties?: { id?: string } } | undefined
      )?.properties?.id;
      if (!poste) return;
      e.preventDefault(); // pas de déplacement de la carte pendant ce geste
      glisseRef.current = poste;
      dejaDeplace = false;
      map.getCanvas().style.cursor = curseurRef.current(false);
      const lacher = () => {
        glisseRef.current = null;
        map.getCanvas().style.cursor = curseurRef.current(false);
        document.removeEventListener('mouseup', lacher);
      };
      document.addEventListener('mouseup', lacher);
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
      // Groupe électrogène d'abord, mais à courte distance : il est souvent collé à son poste.
      const groupe =
        (
          overlay.pickObject({
            x: e.point.x,
            y: e.point.y,
            radius: GROUPE_PICK_RADIUS_PX,
            layerIds: ['groupes-electrogenes'],
          })?.object as { id?: string } | undefined
        )?.id ?? null;
      const poste = groupe ? null : (viser('postes')?.properties?.id ?? null);
      const ligne = groupe || poste ? null : (viser(ID_LIGNES)?.properties?.id ?? null);
      handler({
        x: e.originalEvent.clientX,
        y: e.originalEvent.clientY,
        lngLat: [e.lngLat.lng, e.lngLat.lat],
        poste,
        ligne,
        groupe,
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
    map.on('mousemove', (e) => {
      const glisse = glisseRef.current;
      if (!glisse) return;
      pointerRef.current.onPosteDrag?.(glisse, [e.lngLat.lng, e.lngLat.lat], !dejaDeplace);
      dejaDeplace = true;
    });
    map.on('mousemove', (e) => pointerRef.current.onPointerMove?.([e.lngLat.lng, e.lngLat.lat]));
    map.getCanvas().addEventListener('mouseleave', () => pointerRef.current.onPointerMove?.(null));

    return () => {
      cancelAnimationFrame(image);
      overlayRef.current = null;
      mapRef.current = null;
      enregistrerCarte(null);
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

  // Quadrillage du mode simulation : affiché ou retiré.
  useEffect(() => {
    const g = grilleRef.current;
    g.active = grille;
    if (!grille) g.grille = null;
    const redessiner = () => {
      trierRef.current.majGrille();
      overlayRef.current?.setProps({ layers: trierRef.current.composer() });
    };
    redessiner();
    if (!grille || g.terre !== TERRE_CONTOUR) return;
    let annule = false;
    void chargerTerre().then((terre) => {
      if (annule || terre === g.terre) return;
      g.terre = terre;
      g.grille = null; // à recalculer avec le masque précis
      redessiner();
    });
    return () => {
      annule = true;
    };
  }, [grille]);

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
    layersRef.current = layers;
    trierEtiquettes();
    overlayRef.current?.setProps({
      layers: composer(),
      // Pas d'infobulle pendant le glisser d'un poste.
      getTooltip: getTooltip && ((info) => (glisseRef.current ? null : getTooltip(info))),
      onClick: (info) => onPick?.(info),
      // Curseur selon l'élément survolé (voir `curseurRef`).
      onHover: (info) => {
        survolRef.current = info.object ? (info.layer?.id ?? 'autre') : null;
        const canvas = mapRef.current?.getCanvas();
        if (canvas) canvas.style.cursor = curseurRef.current(false);
      },
      getCursor: ({ isDragging }) => curseurRef.current(isDragging),
    });
  }, [layers, getTooltip, onPick]);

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
