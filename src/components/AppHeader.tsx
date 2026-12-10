import { USE_MOCK } from '../api/client';
import { MOCK_REFERENCE } from '../api/mock/data/reference';

interface AppHeaderProps {
  offlineMap: boolean;
}

/**
 * Bandeau supérieur : titre et indicateurs de contexte.
 */
export function AppHeader({ offlineMap }: AppHeaderProps) {
  return (
    <header className="app-header">
      <h1>Réseau HTB Corse — analyse N-1</h1>
      <div className="app-header__badges">
        {USE_MOCK && (
          <span className="badge badge--warn">
            {MOCK_REFERENCE.fromExcel
              ? 'Mock — données Excel de référence'
              : 'Données factices (mock)'}
          </span>
        )}
        {offlineMap && <span className="badge">Fond de carte hors ligne</span>}
      </div>
    </header>
  );
}
