import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PickingInfo } from '@deck.gl/core';
import { errorMessage } from './api/errors';
import { useNetwork, useNetworkState, useTimelineRange, useUiConfig } from './api/queries';
import { AppHeader } from './components/AppHeader';
import { Disclaimer } from './components/Disclaimer';
import { LayerToggles } from './components/LayerToggles';
import { LignesPanel } from './components/LignesPanel';
import { Legend } from './components/Legend';
import { StatusOverlay } from './components/StatusOverlay';
import { Timeline } from './components/timeline/Timeline';
import { useThrottledValue } from './hooks/useThrottledValue';
import { MapView } from './map/MapView';
import { createTooltip } from './map/tooltip';
import { useNetworkLayers } from './map/useNetworkLayers';
import { useUiStore } from './store/uiStore';
import type { LigneFeature } from './types/api';
import { splitNetwork } from './utils/network';
import { nameStationFeatures } from './utils/placeNames';

/** Pendant un glisser sur la timeline, au plus une requête d'état réseau toutes les 80 ms. */
const STATE_THROTTLE_MS = 80;

/** Mise en page : en-tête, barre latérale (couches, légende), carte + timeline, avertissement. */
export function App() {
  const config = useUiConfig();
  const network = useNetwork();
  const range = useTimelineRange();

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
  const layers = useNetworkLayers(network.data, config.data, networkState.data, names);
  const getTooltip = useMemo(
    () => createTooltip(config.data, networkState.data, names),
    [config.data, networkState.data, names],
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
  const [offlineMap, setOfflineMap] = useState(false);

  const failed = config.error ?? network.error;
  const loading = config.isPending || network.isPending;

  return (
    <div className="app">
      <AppHeader offlineMap={offlineMap} />
      <aside className="sidebar">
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
        <MapView
          layers={layers}
          onOfflineChange={setOfflineMap}
          getTooltip={getTooltip}
          onPick={onPick}
        />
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
      <Disclaimer />
    </div>
  );
}
