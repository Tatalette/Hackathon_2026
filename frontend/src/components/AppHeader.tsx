import { USE_MOCK } from '../api/client';

interface AppHeaderProps {
  offlineMap: boolean;
}

/**
 * Bandeau supérieur : titre et indicateurs de contexte.
 * La date et le scénario courants s'y ajouteront à l'étape 5 (timeline).
 */
export function AppHeader({ offlineMap }: AppHeaderProps) {
  return (
    <header className="app-header">
      <h1>Réseau HTB Corse — analyse N-1</h1>
      <div className="app-header__badges">
        {USE_MOCK && <span className="badge badge--warn">Données factices (mock)</span>}
        {offlineMap && <span className="badge">Fond de carte hors ligne</span>}
      </div>
    </header>
  );
}
