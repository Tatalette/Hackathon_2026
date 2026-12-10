import { useState } from 'react';
import { errorMessage } from './api/errors';
import { useNetwork, useUiConfig } from './api/queries';
import { AppHeader } from './components/AppHeader';
import { Disclaimer } from './components/Disclaimer';
import { LayerToggles } from './components/LayerToggles';
import { Legend } from './components/Legend';
import { StatusOverlay } from './components/StatusOverlay';
import { MapView } from './map/MapView';
import { useNetworkLayers } from './map/useNetworkLayers';

/** Mise en page : en-tête, barre latérale (couches, légende), carte, avertissement. */
export function App() {
  const config = useUiConfig();
  const network = useNetwork();
  const layers = useNetworkLayers(network.data, config.data);
  const [offlineMap, setOfflineMap] = useState(false);

  const failed = config.error ?? network.error;
  const loading = config.isPending || network.isPending;

  return (
    <div className="app">
      <AppHeader offlineMap={offlineMap} />
      <aside className="sidebar">
        <LayerToggles />
        {config.data && <Legend config={config.data} />}
      </aside>
      <main className="map-area">
        <MapView layers={layers} onOfflineChange={setOfflineMap} />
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
      </main>
      <Disclaimer />
    </div>
  );
}
