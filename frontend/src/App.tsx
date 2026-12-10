import { useCallback, useEffect, useMemo } from 'react';
import type { PickingInfo } from '@deck.gl/core';
import { LineLayer } from '@deck.gl/layers';
import { errorMessage } from './api/errors';
import {
  VARIABLE_RAFALES,
  useGroupesElectrogenes,
  useNetwork,
  useNetworkState,
  useRafalesGrille,
  useTimelineRange,
  useUiConfig,
} from './api/queries';
import { AppHeader } from './components/AppHeader';
import { CreationModal } from './components/CreationModal';
import { DrawingBanner } from './components/DrawingBanner';
import { MapContextMenu as ContextMenuPopup } from './components/MapContextMenu';
import { LayerToggles } from './components/LayerToggles';
import { Legend } from './components/Legend';
import { LignesPanel } from './components/LignesPanel';
import { ReglagesCarte } from './components/ReglagesCarte';
import { StatusOverlay } from './components/StatusOverlay';
import { Timeline } from './components/timeline/Timeline';
import { FULL_DAY } from './map/dayNight';
import { corseNight } from './utils/sun';
import { parseIso } from './utils/time';
import { FiltreChat } from './courant/FiltreChat';
import { PanneauCourant } from './courant/PanneauCourant';
import type { ContexteCarte } from './courant/moteur';
import { useThrottledValue } from './hooks/useThrottledValue';
import { type MapContextMenu, MapView } from './map/MapView';
import { useTerrain3D } from './map/terrain/useTerrain3D';
import { ID_PICTOS } from './map/layers/pictosLayer';
import { createTooltip } from './map/tooltip';
import { useDemAvailability } from './map/useDemAvailability';
import { MeteoPanel } from './meteo/MeteoPanel';
import { useMeteo } from './meteo/useMeteo';
import { useMeteoLayers } from './meteo/useMeteoLayers';
import { useNetworkLayers } from './map/useNetworkLayers';
import { useUiStore } from './store/uiStore';
import {
  fromNetwork,
  groupesAGenerer,
  namesOf,
  simulatedState,
  toNetwork,
} from './simulation/model';
import { SimulationBar } from './simulation/SimulationBar';
import { simulationCsv } from './simulation/exportCsv';
import { horodatage, telecharger } from './utils/telecharger';
import { SimulationMenu } from './simulation/SimulationMenu';
import { type SimCible, useSimulationStore } from './simulation/store';
import type { LigneFeature } from './types/api';
import { splitNetwork } from './utils/network';
import { nameStationFeatures } from './utils/placeNames';
import { rafalesDemain } from './utils/rafales';

/** Pendant un glisser sur la timeline, au plus une requête d'état réseau toutes les 80 ms. */
const STATE_THROTTLE_MS = 80;
/** En simulation 3D, recalcul des altitudes du réseau modifié au plus toutes les 400 ms. */
const TERRAIN_THROTTLE_MS = 400;
/** Place occupée par les widgets de gauche et par le panneau Courant (largeur + marges, px),
 *  pour que la carte cadre l'île dans l'espace resté libre. Voir --widgets-largeur et
 *  --courant-largeur dans styles/app.css. */
const WIDGETS_INSET_PX = 280 + 16;
const COURANT_INSET_PX = 360 + 16;

/**
 * Mise en page immersive : l'en-tête (titre, avertissement, boutons des panneaux), puis la carte
 * en plein écran. Les widgets flottent au-dessus : vue, fond, couches, légende et état des lignes
 * à gauche ; timeline en bas ; assistant Courant (qui pilote la carte) à droite.
 */
export function App() {
  const config = useUiConfig();
  const network = useNetwork();
  const range = useTimelineRange();

  // Fond de carte et vue 2D / 3D.
  const { offline } = useDemAvailability();
  const baseMap = useUiStore((s) => s.baseMap);
  const viewMode = useUiStore((s) => s.viewMode);
  const exaggeration = useUiStore((s) => s.exaggeration);

  // Date de la timeline et état du réseau à cette date.
  const datetime = useUiStore((s) => s.datetime);
  const setDatetime = useUiStore((s) => s.setDatetime);
  const queriedDatetime = useThrottledValue(datetime, STATE_THROTTLE_MS);

  // Cycle jour / nuit : obscurité du fond de carte à la date affichée.
  const dayNightOn = useUiStore((s) => s.dayNight);
  const dayNightLevel = useMemo(
    () => (dayNightOn && datetime ? corseNight(parseIso(datetime)) : FULL_DAY),
    [dayNightOn, datetime],
  );
  const realState = useNetworkState(queriedDatetime);

  // Date initiale : début de l'historique, dès que la période est connue.
  useEffect(() => {
    if (range.data && datetime === null) setDatetime(range.data.histo.debut);
  }, [range.data, datetime, setDatetime]);

  const realSplit = useMemo(
    () => (network.data ? splitNetwork(network.data) : null),
    [network.data],
  );
  // Noms lisibles des postes (commune la plus proche), les identifiants étant anonymisés.
  const realNames = useMemo(() => nameStationFeatures(realSplit?.postes ?? []), [realSplit]);

  // Mode simulation : le réseau affiché est la copie modifiée localement, son état recalculé.
  const simActive = useSimulationStore((s) => s.active);
  const simReseau = useSimulationStore((s) => s.reseau);
  const simulation = simActive && simReseau ? simReseau : null;
  const networkData = useMemo(
    () => (simulation ? toNetwork(simulation) : network.data),
    [simulation, network.data],
  );
  // Altitudes en 3D, recalculées sur le réseau affiché (simulé compris) au plus toutes les
  // TERRAIN_THROTTLE_MS pendant un glisser.
  const terrainNetwork = useThrottledValue(networkData, TERRAIN_THROTTLE_MS);
  const terrain = useTerrain3D(terrainNetwork, offline ?? false);
  const names = useMemo(
    () => (simulation ? namesOf(simulation, realNames) : realNames),
    [simulation, realNames],
  );
  const stateData = useMemo(
    () => (simulation ? simulatedState(simulation, realState.data) : realState.data),
    [simulation, realState.data],
  );
  const split = useMemo(() => (networkData ? splitNetwork(networkData) : null), [networkData]);
  const lignes = useMemo(() => split?.lignes ?? [], [split]);

  // Rafales prévues demain, chargées seulement quand les lignes sont colorées par le vent.
  const colorMode = useUiStore((s) => s.colorMode);
  const rafalesGrille = useRafalesGrille(colorMode === 'vent');
  const rafales = useMemo(
    () =>
      rafalesGrille.data
        ? rafalesDemain(rafalesGrille.data, VARIABLE_RAFALES, lignes).rafales
        : null,
    [rafalesGrille.data, lignes],
  );
  const rafalesAffichees = colorMode === 'vent' ? rafales : null;

  // Données transmises à Courant au moment d'une question.
  // L'œil de l'en-tête masque widgets, chat et contrôles de carte ; la timeline reste.
  const masquee = useUiStore((s) => s.interfaceMasquee);
  const courantOpen = useUiStore((s) => s.courantOpen) && !masquee;
  const widgetsOpen = useUiStore((s) => s.widgetsOpen) && !masquee;
  const contexte = useMemo<ContexteCarte | null>(
    () =>
      config.data && split
        ? { config: config.data, lignes, postes: split.postes, names, state: stateData }
        : null,
    [config.data, split, lignes, names, stateData],
  );
  const { layers: reseauLayers, apparition } = useNetworkLayers(
    networkData,
    config.data,
    stateData,
    names,
    offline ?? false,
    terrain.value,
    rafalesAffichees,
    simulation ? simulation.groupes : null,
  );
  // Météo à l'heure du panneau Météo : fond et icônes en 2D, orages et vent animés en 3D,
  // panneaux danger près des lignes et postes HTB exposés au vent violent.
  const meteo = useMeteo();
  const reseauMeteo = useMemo(
    () => (split ? { lignes: split.lignes, postes: split.postes, names } : null),
    [split, names],
  );
  const meteoLayers = useMeteoLayers(
    meteo.grille.data,
    meteo.t,
    config.data?.meteo,
    meteo.actif,
    viewMode === '3d',
    terrain.value ? exaggeration : 1,
    terrain.value !== null,
    reseauMeteo,
  );
  const layers = useMemo(
    () => [...meteoLayers.dessous, ...reseauLayers, ...meteoLayers.dessus],
    [meteoLayers, reseauLayers],
  );
  const getTooltip = useMemo(() => {
    const tooltip = createTooltip(config.data, stateData, names, rafalesAffichees);
    // Pas d'infobulle pendant un menu ou un outil de simulation : elle masquerait la carte.
    return (info: PickingInfo) => {
      const sim = useSimulationStore.getState();
      return sim.menu || sim.outil.kind !== 'aucun' ? null : tooltip(info);
    };
  }, [config.data, stateData, names, rafalesAffichees]);
  // Clic sur une ligne de la carte : sélection (ou désélection) ; clic dans le vide : désélection.
  // En simulation, le clic sert aussi à poser le poste déplacé ou à choisir le poste à relier.
  const selectLigne = useUiStore((s) => s.selectLigne);
  const onPick = useCallback(
    ({ object, layer }: PickingInfo) => {
      // Outil de simulation en cours : le clic est traité par `onMapClick`.
      if (useSimulationStore.getState().outil.kind !== 'aucun') return;
      // Un clic sur un pictogramme sélectionne la ligne, comme un clic sur son tracé.
      const surLigne = layer?.id === 'lignes' || layer?.id === ID_PICTOS;
      const id = surLigne ? (object as LigneFeature).properties.id : null;
      selectLigne(id !== null && id === useUiStore.getState().selectedLigne ? null : id);
    },
    [selectLigne],
  );

  // Entrée en simulation : plan technique (le satellite reste au choix) et vue à plat.
  const setBaseMap = useUiStore((s) => s.setBaseMap);
  // Groupes électrogènes réels, copiés dans la simulation à côté des groupes fictifs.
  const groupesReels = useGroupesElectrogenes().data;
  const basculerSimulation = useMemo(() => {
    if (!network.data) return undefined;
    const reel = network.data;
    return () => {
      const sim = useSimulationStore.getState();
      if (sim.active) {
        sim.quitter();
        return;
      }
      setBaseMap('technique');
      selectLigne(null);
      sim.entrer(() => fromNetwork(reel, realNames, groupesReels));
    };
  }, [network.data, realNames, groupesReels, setBaseMap, selectLigne]);
  const reinitialiser = useCallback(() => {
    if (network.data)
      useSimulationStore
        .getState()
        .reinitialiser(fromNetwork(network.data, realNames, groupesReels));
  }, [network.data, realNames, groupesReels]);

  // Export CSV du réseau simulé (postes, lignes, alimentation recalculée).
  const exporterSimulation = useCallback(() => {
    const reseau = useSimulationStore.getState().reseau;
    if (!reseau) return;
    // BOM : Excel lit alors correctement les accents.
    const csv = new Blob(['\uFEFF', simulationCsv(reseau, stateData)], {
      type: 'text/csv;charset=utf-8',
    });
    telecharger(csv, `simulation-reseau_${horodatage(stateData?.datetime)}.csv`);
  }, [stateData]);

  // Groupes électrogènes fictifs près des postes non alimentés ou à risque N-1.
  const genererGroupes = useCallback(() => {
    const sim = useSimulationStore.getState();
    if (!sim.reseau || !stateData) return;
    const n = sim.ajouterGroupes(groupesAGenerer(sim.reseau, stateData));
    const s = n > 1 ? 's' : '';
    sim.notifier(n === 0 ? 'Aucun poste à secourir' : `${n} groupe${s} fictif${s} ajouté${s}`);
  }, [stateData]);

  // Clic droit (simulation seulement ; en mode normal la carte n'est pas modifiable).
  const onContextMenu = useCallback(({ x, y, lngLat, poste, ligne, groupe }: MapContextMenu) => {
    const sim = useSimulationStore.getState();
    if (sim.outil.kind !== 'aucun') return;
    const cible: SimCible = groupe
      ? { kind: 'groupe', id: groupe }
      : poste
        ? { kind: 'poste', id: poste }
        : ligne
          ? { kind: 'ligne', id: ligne }
          : { kind: 'carte', lngLat };
    sim.ouvrirMenu({ x, y, cible });
  }, []);
  // Clic pendant un outil : on pose le poste déplacé, ou on relie au poste cliqué.
  const onMapClick = useCallback(
    ({ lngLat, poste }: { lngLat: [number, number]; poste: string | null }) => {
      const sim = useSimulationStore.getState();
      // L'état d'avant le déplacement a été mémorisé au choix de l'outil.
      if (sim.outil.kind === 'deplacer') sim.deplacerPoste(sim.outil.id, lngLat, false);
      else if (sim.outil.kind === 'relier' && poste) sim.ajouterLigne(sim.outil.depuis, poste);
      else return;
      sim.setOutil({ kind: 'aucun' });
      sim.setCurseur(null);
    },
    [],
  );
  // Glisser-déposer d'un poste au clic gauche maintenu : une seule étape d'historique.
  const onPosteDrag = useCallback((id: string, lngLat: [number, number], debut: boolean) => {
    const sim = useSimulationStore.getState();
    if (debut) sim.memoriser();
    sim.deplacerPoste(id, lngLat, false);
  }, []);
  // Souris : le poste déplacé la suit, la ligne en cours de tracé aussi.
  const outil = useSimulationStore((s) => s.outil);
  const onPointerMove = useCallback((lngLat: [number, number] | null) => {
    const sim = useSimulationStore.getState();
    if (sim.outil.kind === 'deplacer' && lngLat) sim.deplacerPoste(sim.outil.id, lngLat, false);
    else if (sim.outil.kind === 'relier') sim.setCurseur(lngLat);
  }, []);
  // Clavier en simulation. Échap : ferme le menu, ou abandonne le déplacement (le poste revient)
  // ou le tracé. Ctrl+Z : annuler ; Ctrl+Y ou Ctrl+Maj+Z : rétablir (hors champs de saisie).
  useEffect(() => {
    if (!simActive) return;
    const onKey = (e: KeyboardEvent) => {
      const sim = useSimulationStore.getState();
      if (e.key === 'Escape') {
        if (sim.menu) sim.fermerMenu();
        else if (sim.outil.kind === 'deplacer') sim.abandonnerGeste();
        if (sim.outil.kind !== 'aucun') sim.setOutil({ kind: 'aucun' });
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || sim.menu) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea')) return;
      const touche = e.key.toLowerCase();
      if (touche === 'z' && !e.shiftKey) sim.annuler();
      else if (touche === 'y' || (touche === 'z' && e.shiftKey)) sim.retablir();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [simActive]);
  // Aperçu de la ligne en cours de tracé, du poste de départ à la souris.
  const curseur = useSimulationStore((s) => s.curseur);
  const menu = useSimulationStore((s) => s.menu);
  const layersAffichees = useMemo(() => {
    if (!simulation || outil.kind !== 'relier' || !curseur) return layers;
    const depart = simulation.postes.find((p) => p.id === outil.depuis);
    if (!depart) return layers;
    return [
      ...layers,
      new LineLayer<{ from: [number, number]; to: [number, number] }>({
        id: 'sim-trace',
        data: [{ from: [depart.lon, depart.lat], to: curseur }],
        getSourcePosition: (d) => d.from,
        getTargetPosition: (d) => d.to,
        getColor: [255, 179, 0, 230],
        getWidth: 2.5,
        widthUnits: 'pixels',
      }),
    ];
  }, [layers, simulation, outil, curseur]);

  const failed = config.error ?? network.error;
  const loading = config.isPending || network.isPending;

  return (
    <div className="app">
      <AppHeader
        offlineMap={offline ?? false}
        simulation={simActive}
        onSimulation={basculerSimulation}
        onExporter={simActive ? exporterSimulation : undefined}
        onGenererGroupes={simActive ? genererGroupes : undefined}
      />
      <main
        className="map-area"
        data-simulation={simActive || undefined}
        data-outil={simActive && outil.kind !== 'aucun' ? outil.kind : undefined}
        data-widgets={widgetsOpen || undefined}
        data-courant={courantOpen || undefined}
        data-masquee={masquee || undefined}
      >
        {/* La carte attend le test du relief pour démarrer directement sur le bon fond. */}
        {offline !== undefined && (
          <MapView
            layers={layersAffichees}
            // L'apparition en toile ne se rejoue pas à chaque modification de la simulation.
            apparition={simActive ? null : apparition}
            baseMap={baseMap}
            offline={offline}
            viewMode={viewMode}
            exaggeration={exaggeration}
            getTooltip={getTooltip}
            onPick={onPick}
            insets={{
              left: widgetsOpen ? WIDGETS_INSET_PX : 0,
              right: courantOpen ? COURANT_INSET_PX : 0,
            }}
            dayNight={dayNightLevel}
            onContextMenu={simActive ? onContextMenu : undefined}
            onMapClick={simActive ? onMapClick : undefined}
            onPointerMove={simActive ? onPointerMove : undefined}
            editable={simActive}
            grille={simActive}
            onPosteDrag={simActive && outil.kind === 'aucun' ? onPosteDrag : undefined}
          />
        )}
        {failed ? (
          <StatusOverlay
            kind="error"
            message={`Impossible de charger le réseau : ${errorMessage(failed)}`}
            onRetry={() => {
              void config.refetch();
              void network.refetch();
            }}
          />
        ) : (
          loading && <StatusOverlay kind="loading" message="Chargement du réseau…" />
        )}
        {range.data && config.data && (
          <Timeline
            names={names}
            range={range.data}
            config={config.data}
            state={stateData}
            fetching={realState.isFetching}
            error={realState.error}
          />
        )}
        {widgetsOpen && (
          <aside className="sidebar" aria-label="Réglages et état du réseau">
            {config.data && <MeteoPanel config={config.data.meteo} vue3d={viewMode === '3d'} />}
            <LayerToggles />
            {config.data && <Legend config={config.data} />}
            {config.data && (
              <LignesPanel config={config.data} lignes={lignes} names={names} state={stateData} />
            )}
          </aside>
        )}
        {!masquee && <ReglagesCarte offline={offline ?? false} terrainLoading={terrain.loading} />}
        {simActive && (
          <SimulationBar
            onReinitialiser={reinitialiser}
            onQuitter={() => useSimulationStore.getState().quitter()}
          />
        )}
        {simActive && menu && (
          <SimulationMenu key={JSON.stringify(menu)} menu={menu} names={names} state={stateData} />
        )}
        {!masquee && <FiltreChat />}
        {courantOpen && <PanneauCourant contexte={contexte} />}
        <ContextMenuPopup />
        <CreationModal />
        <DrawingBanner />
      </main>
    </div>
  );
}
