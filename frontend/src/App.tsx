import { useCallback, useEffect, useMemo } from 'react';
import type { PickingInfo } from '@deck.gl/core';
import { errorMessage } from './api/errors';
import {
  VARIABLE_RAFALES,
  useNetwork,
  useNetworkState,
  useRafalesGrille,
  useTimelineRange,
  useUiConfig,
} from './api/queries';
import { AppHeader } from './components/AppHeader';
import { BaseMapSwitcher } from './components/BaseMapSwitcher';
import { GestionPanel } from './components/GestionPanel';
import { LayerToggles } from './components/LayerToggles';
import { Legend } from './components/Legend';
import { LignesPanel } from './components/LignesPanel';
import { StatusOverlay } from './components/StatusOverlay';
import { Timeline } from './components/timeline/Timeline';
import { FULL_DAY } from './map/dayNight';
import { corseNight } from './utils/sun';
import { parseIso } from './utils/time';
import { ViewControls } from './components/ViewControls';
import { FiltreChat } from './courant/FiltreChat';
import { PanneauCourant } from './courant/PanneauCourant';
import type { ContexteCarte } from './courant/moteur';
import { useThrottledValue } from './hooks/useThrottledValue';
import { MapView } from './map/MapView';
import { useTerrain3D } from './map/terrain/useTerrain3D';
import { createTooltip } from './map/tooltip';
import { useDemAvailability } from './map/useDemAvailability';
import { MeteoPanel } from './meteo/MeteoPanel';
import { useMeteo } from './meteo/useMeteo';
import { useMeteoLayers } from './meteo/useMeteoLayers';
import { useNetworkLayers } from './map/useNetworkLayers';
import { useUiStore } from './store/uiStore';
import type { LigneFeature } from './types/api';
import { splitNetwork } from './utils/network';
import { nameStationFeatures } from './utils/placeNames';
import { rafalesDemain } from './utils/rafales';

/** Pendant un glisser sur la timeline, au plus une requête d'état réseau toutes les 80 ms. */
const STATE_THROTTLE_MS = 80;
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
  const terrain = useTerrain3D(network.data, offline ?? false);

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
  const networkState = useNetworkState(queriedDatetime);

  // Date initiale : début de l'historique, dès que la période est connue.
  useEffect(() => {
    if (range.data && datetime === null) setDatetime(range.data.histo.debut);
  }, [range.data, datetime, setDatetime]);

  const split = useMemo(() => (network.data ? splitNetwork(network.data) : null), [network.data]);
  const lignes = useMemo(() => split?.lignes ?? [], [split]);
  // Noms lisibles des postes (commune la plus proche), les identifiants étant anonymisés.
  const names = useMemo(() => nameStationFeatures(split?.postes ?? []), [split]);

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
        ? { config: config.data, lignes, postes: split.postes, names, state: networkState.data }
        : null,
    [config.data, split, lignes, names, networkState.data],
  );
  const { layers: reseauLayers, apparition } = useNetworkLayers(
    network.data,
    config.data,
    networkState.data,
    names,
    offline ?? false,
    terrain.value,
    rafalesAffichees,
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
  const getTooltip = useMemo(
    () => createTooltip(config.data, networkState.data, names, rafalesAffichees),
    [config.data, networkState.data, names, rafalesAffichees],
  );
  // Clic sur une ligne de la carte : sélection (ou désélection) ; clic dans le vide : désélection.
  const selectLigne = useUiStore((s) => s.selectLigne);
  const onPick = useCallback(
    ({ object, layer }: PickingInfo) => {
      const id = layer?.id === 'lignes' ? (object as LigneFeature).properties.id : null;
      selectLigne(id !== null && id === useUiStore.getState().selectedLigne ? null : id);
    },
    [selectLigne],
  );

  const failed = config.error ?? network.error;
  const loading = config.isPending || network.isPending;

  return (
    <div className="app">
      <AppHeader offlineMap={offline ?? false} />
      <main
        className="map-area"
        data-widgets={widgetsOpen || undefined}
        data-courant={courantOpen || undefined}
        data-masquee={masquee || undefined}
      >
        {/* La carte attend le test du relief pour démarrer directement sur le bon fond. */}
        {offline !== undefined && (
          <MapView
            layers={layers}
            apparition={apparition}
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
            state={networkState.data}
            fetching={networkState.isFetching}
            error={networkState.error}
          />
        )}
        {widgetsOpen && (
          <aside className="sidebar" aria-label="Réglages et état du réseau">
            <ViewControls offline={offline ?? false} terrainLoading={terrain.loading} />
            {config.data && <MeteoPanel config={config.data.meteo} vue3d={viewMode === '3d'} />}
            <BaseMapSwitcher offline={offline ?? false} />
            <LayerToggles />
            <GestionPanel />
            {config.data && <Legend config={config.data} />}
            {config.data && (
              <LignesPanel
                config={config.data}
                lignes={lignes}
                names={names}
                state={networkState.data}
              />
            )}
          </aside>
        )}
        {!masquee && <FiltreChat />}
        {courantOpen && <PanneauCourant contexte={contexte} />}
      </main>
    </div>
  );
}
