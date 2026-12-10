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
import { Disclaimer } from './components/Disclaimer';
import { LayerToggles } from './components/LayerToggles';
import { Legend } from './components/Legend';
import { LignesPanel } from './components/LignesPanel';
import { StatusOverlay } from './components/StatusOverlay';
import { Timeline } from './components/timeline/Timeline';
import { ViewControls } from './components/ViewControls';
import { PanneauCourant } from './courant/PanneauCourant';
import type { ContexteCarte } from './courant/moteur';
import { useThrottledValue } from './hooks/useThrottledValue';
import { MapView } from './map/MapView';
import { useTerrain3D } from './map/terrain/useTerrain3D';
import { createTooltip } from './map/tooltip';
import { useDemAvailability } from './map/useDemAvailability';
import { useNetworkLayers } from './map/useNetworkLayers';
import { useUiStore } from './store/uiStore';
import type { LigneFeature } from './types/api';
import { splitNetwork } from './utils/network';
import { nameStationFeatures } from './utils/placeNames';
import { rafalesDemain } from './utils/rafales';

/** Pendant un glisser sur la timeline, au plus une requête d'état réseau toutes les 80 ms. */
const STATE_THROTTLE_MS = 80;

/**
 * Mise en page : en-tête, barre latérale (vue, fond, couches, légende, état des lignes),
 * carte + timeline, panneau de l'assistant Courant (qui pilote la carte), avertissement.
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
  const courantOpen = useUiStore((s) => s.courantOpen);
  const contexte = useMemo<ContexteCarte | null>(
    () =>
      config.data && split
        ? { config: config.data, lignes, postes: split.postes, names, state: networkState.data }
        : null,
    [config.data, split, lignes, names, networkState.data],
  );
  const layers = useNetworkLayers(
    network.data,
    config.data,
    networkState.data,
    names,
    offline ?? false,
    terrain.value,
    rafalesAffichees,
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
    <div className={courantOpen ? 'app app--courant' : 'app'}>
      <AppHeader offlineMap={offline ?? false} />
      <aside className="sidebar">
        <ViewControls offline={offline ?? false} terrainLoading={terrain.loading} />
        <BaseMapSwitcher offline={offline ?? false} />
        <LayerToggles />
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
      <main className="map-area">
        {/* La carte attend le test du relief pour démarrer directement sur le bon fond. */}
        {offline !== undefined && (
          <MapView
            layers={layers}
            baseMap={baseMap}
            offline={offline}
            viewMode={viewMode}
            exaggeration={exaggeration}
            getTooltip={getTooltip}
            onPick={onPick}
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
      </main>
      {courantOpen && <PanneauCourant contexte={contexte} />}
      <Disclaimer />
    </div>
  );
}
