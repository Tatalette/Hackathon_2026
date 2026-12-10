import { errorMessage } from './api/errors';
import { useNetwork, useUiConfig } from './api/queries';
import { AppHeader } from './components/AppHeader';
import { BaseMapSwitcher } from './components/BaseMapSwitcher';
import { Disclaimer } from './components/Disclaimer';
import { LayerToggles } from './components/LayerToggles';
import { Legend } from './components/Legend';
import { StatusOverlay } from './components/StatusOverlay';
import { MapView } from './map/MapView';
import { useDemAvailability } from './map/useDemAvailability';
import { useNetworkLayers } from './map/useNetworkLayers';
import { useUiStore } from './store/uiStore';

/** Mise en page : en-tête, barre latérale (fond, couches, légende), carte, avertissement. */
export function App() {
  const config = useUiConfig();
  const network = useNetwork();
  const { offline } = useDemAvailability();
  const baseMap = useUiStore((s) => s.baseMap);
  const layers = useNetworkLayers(network.data, config.data, offline ?? false);

  const failed = config.error ?? network.error;
  const loading = config.isPending || network.isPending;

  return (
    <div className="app">
      <AppHeader offlineMap={offline ?? false} />
      <aside className="sidebar">
        <BaseMapSwitcher offline={offline ?? false} />
        <LayerToggles />
        {config.data && <Legend config={config.data} />}
      </aside>
      <main className="map-area">
        {/* La carte attend le test du relief pour démarrer directement sur le bon fond. */}
        {offline !== undefined && <MapView layers={layers} baseMap={baseMap} offline={offline} />}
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
