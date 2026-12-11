/**
 * Carte MapLibre + deck.gl (via MapboxOverlay en mode entrelacé).
 *
 * La carte est créée une seule fois ; ensuite on met à jour séparément :
 *  - le style du fond (changement de fond) ;
 *  - la vue 2D / 3D (terrain en relief, inclinaison, rotation) et l'exagération du relief ;
 *  - les couches deck.gl, l'infobulle et le clic ;
 *  - le cadrage demandé par l'interface (clic sur une ligne de la liste).
 */
import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, NavigationControl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay, type MapboxOverlayProps } from '@deck.gl/mapbox';
import { Layer, type LayersList, type PickingInfo } from '@deck.gl/core';
import { TripsLayer } from '@deck.gl/geo-layers';
import { PathLayer, ScatterplotLayer } from '@deck.gl/layers';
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
import { ID_PICTOS } from './layers/pictosLayer';
import type { LigneFeature, PosteFeature } from '../types/api';
import { type Grille, creerGrille, grilleValable, pasGrille } from './layers/grilleLayer';
import { TERRE_CONTOUR, type Terre, chargerTerre } from './terre';
import { CAMERA_3D, MAX_PITCH } from './terrain/terrain3d';
import { eviterEnvoisDemInutiles } from './basemaps/demUploads';
import { type DayNight, FULL_DAY, applyDayNight } from './dayNight';
import type { CreerApercu, PointCarte } from '../simulation/apercu';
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
  /** Clic gauche : point de la carte et élément visé (outils et sélection du mode simulation). */
  onMapClick?: (e: {
    lngLat: [number, number];
    /** Poste le plus proche du clic (outils : déplacer, relier). */
    poste: string | null;
    /** Élément sous la souris, le même que celui de l'infobulle (sélection). */
    cible: { kind: 'poste' | 'groupe' | 'ligne'; id: string } | null;
  }) => void;
  /** Glisser-déposer d'un poste au clic gauche maintenu (mode simulation, sans outil actif). */
  /** `debut` : premier déplacement du geste (pour l'historique « Annuler »). */
  onPosteDrag?: (id: string, lngLat: [number, number], debut: boolean) => void;
  /** Quadrillage bleu « blueprint » sous le réseau (mode simulation). */
  grille?: boolean;
  /** Carte modifiable (mode simulation) : curseur flèche, main sur les postes déplaçables. */
  editable?: boolean;
  /** Aperçu sous la souris (outils de simulation), redessiné à chaque mouvement hors React. */
  creerApercu?: CreerApercu | null;
  /** Position de la souris sur la carte, `null` quand elle la quitte. */
  onPointerMove?: (lngLat: [number, number] | null) => void;
  /** Appui du bouton gauche sur un poste (simulation) : il est sélectionné, même s'il glisse. */
  onPosteAppui?: (id: string) => void;
  /** Poste sous la souris (`null` : aucun), pour les raccourcis clavier de la simulation. */
  onSurvolPoste?: (id: string | null) => void;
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
  creerApercu = null,
  onPointerMove,
  onSurvolPoste,
  onPosteAppui,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const sortieSurvolRef = useRef<number | null>(null);
  const focusRequest = useUiStore((s) => s.focusRequest);
  // Heure de l'apparition en toile (ms) ; `null` : réseau complet. Lue à chaque image, hors React.
  const heureRef = useRef<number | null>(null);
  const layersRef = useRef(layers);
  // Étiquettes gardées pour la vue actuelle (les autres chevauchent une plus importante).
  const etiquettesRef = useRef<{ visibles: EtiquettesVisibles; empreinte: string } | null>(null);

  // Aperçu de l'outil de simulation et position de la souris sur la carte.
  const apercuRef = useRef(creerApercu);
  const sourisRef = useRef<PointCarte | null>(null);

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
    const apercu = apercuRef.current?.(sourisRef.current) ?? [];
    const g = grilleRef.current;
    return [...(g.active && g.grille ? [g.grille.layer] : []), ...couches, ...apercu];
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
  const pointerRef = useRef({
    onContextMenu,
    onMapClick,
    onPosteDrag,
    onPointerMove,
    onSurvolPoste,
    onPosteAppui,
    editable,
  });
  // Poste en cours de glisser-déposer, et couche survolée (`null` : rien sous la souris).
  const glisseRef = useRef<string | null>(null);
  const survolRef = useRef<string | null>(null);
  /**
   * Curseur de la carte. deck.gl l'impose à chaque image (`getCursor`), on le calcule donc ici :
   * main sur un élément cliquable ; carte modifiable : flèche dans le vide, main ouverte sur un
   * poste (déplaçable), fermée pendant le glisser, doigt sur une ligne.
   */
  const curseurRef = useRef((isDragging: boolean): string => {
    // Tracé d'une ligne depuis le menu contextuel : viseur.
    if (useUiStore.getState().lineDrawing) return 'crosshair';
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
    pointerRef.current = {
      onContextMenu,
      onMapClick,
      onPosteDrag,
      onPointerMove,
      onSurvolPoste,
      onPosteAppui,
      editable,
    };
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
    garderAttributionRepliee(map);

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
      // Un clic sur la carte quitte le champ de saisie en cours (chat…) : sinon les raccourcis
      // clavier, Retour arrière compris, continueraient d'aller dans ce champ.
      const actif = document.activeElement;
      if (
        actif instanceof HTMLElement &&
        actif.matches('input, textarea, select, [contenteditable]')
      )
        actif.blur();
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
      pointerRef.current.onPosteAppui?.(poste);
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
      const viser = (layerIds: string[]) =>
        overlay.pickObject({ x: e.point.x, y: e.point.y, radius: PICKING_RADIUS_PX, layerIds });
      const poste =
        (viser(['postes'])?.object as { properties?: { id?: string } } | undefined)?.properties
          ?.id ?? null;
      // Comme le survol : l'objet le plus haut sous la souris, toutes couches confondues.
      const dessus = viser(['groupes-electrogenes', 'postes', ID_LIGNES, ID_PICTOS]);
      const objet = dessus?.object as { id?: string; properties?: { id?: string } } | undefined;
      const couche = dessus?.layer?.id;
      const kind =
        couche === 'groupes-electrogenes' ? 'groupe' : couche === 'postes' ? 'poste' : 'ligne';
      const id = kind === 'groupe' ? objet?.id : objet?.properties?.id;
      handler({
        lngLat: [e.lngLat.lng, e.lngLat.lat],
        poste,
        cible: dessus && id ? { kind, id } : null,
      });
    });
    map.on('mousemove', (e) => {
      const glisse = glisseRef.current;
      if (!glisse) return;
      pointerRef.current.onPosteDrag?.(glisse, [e.lngLat.lng, e.lngLat.lat], !dejaDeplace);
      dejaDeplace = true;
    });
    // L'aperçu de l'outil suit la souris, au plus une fois par image.
    let imageApercu = 0;
    const suivreSouris = (point: PointCarte | null) => {
      sourisRef.current = point;
      if (!apercuRef.current || imageApercu) return;
      imageApercu = requestAnimationFrame(() => {
        imageApercu = 0;
        overlay.setProps({ layers: trierRef.current.composer() });
      });
    };
    map.on('mousemove', (e) => {
      suivreSouris([e.lngLat.lng, e.lngLat.lat, map.queryTerrainElevation(e.lngLat) ?? 0]);
      pointerRef.current.onPointerMove?.([e.lngLat.lng, e.lngLat.lat]);
    });
    map.getCanvas().addEventListener('mouseleave', () => {
      suivreSouris(null);
      pointerRef.current.onPointerMove?.(null);
    });

    return () => {
      cancelAnimationFrame(image);
      cancelAnimationFrame(imageApercu);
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

  // Outil de simulation pris ou reposé : l'aperçu apparaît tout de suite sous la souris.
  useEffect(() => {
    apercuRef.current = creerApercu;
    overlayRef.current?.setProps({ layers: trierRef.current.composer() });
  }, [creerApercu]);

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
      // Pas d'infobulle pendant le glisser d'un poste.
      getTooltip: getTooltip && ((info) => (glisseRef.current ? null : getTooltip(info))),
      onClick: (info) => onPick?.(info),
      // Élément survolé et curseur (voir `curseurRef`).
      onHover: (info) => {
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
        survolRef.current = info.object ? (info.layer?.id ?? 'autre') : null;
        const poste =
          info.layer?.id === 'postes' && info.object
            ? (info.object as PosteFeature).properties.id
            : null;
        pointerRef.current.onSurvolPoste?.(poste);
        const canvas = mapRef.current?.getCanvas();
        if (canvas) canvas.style.cursor = curseurRef.current(false);
      },
      getCursor: ({ isDragging }) => curseurRef.current(isDragging),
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

/**
 * Attribution des fonds réduite au bouton « i ». MapLibre la déplie au départ et à chaque
 * nouvelle source (le relief arrive après le fond) : on la replie, sauf si l'utilisateur l'a
 * ouverte lui-même d'un clic sur « i ».
 */
function garderAttributionRepliee(map: MapLibreMap) {
  const conteneur = map.getContainer();
  let ouverteParClic = false;
  conteneur.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.maplibregl-ctrl-attrib-button'))
      return;
    // Le clic bascule l'état : on retient celui qu'il donne.
    const attrib = conteneur.querySelector('.maplibregl-ctrl-attrib');
    ouverteParClic = attrib?.classList.contains('maplibregl-compact-show') ?? false;
  });
  const attrib = conteneur.querySelector('.maplibregl-ctrl-attrib');
  if (!attrib) return;
  const replier = () => {
    if (!ouverteParClic && attrib.classList.contains('maplibregl-compact-show'))
      attrib.classList.remove('maplibregl-compact-show');
  };
  new MutationObserver(replier).observe(attrib, { attributes: true, attributeFilter: ['class'] });
  replier();
}
