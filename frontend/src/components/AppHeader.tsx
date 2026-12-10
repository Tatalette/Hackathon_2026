import { USE_MOCK } from '../api/client';
import { MOCK_REFERENCE } from '../api/mock/data/reference';
import { useUiStore } from '../store/uiStore';

interface AppHeaderProps {
  offlineMap: boolean;
}

/**
 * Bandeau supérieur : titre, indicateurs de contexte, ouverture du panneau Courant.
 */
export function AppHeader({ offlineMap }: AppHeaderProps) {
  const courantOpen = useUiStore((s) => s.courantOpen);
  const setCourantOpen = useUiStore((s) => s.setCourantOpen);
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
        <button
          type="button"
          className="courant-ouvrir"
          aria-pressed={courantOpen}
          onClick={() => setCourantOpen(!courantOpen)}
        >
          <span className="courant-ouvrir__point" aria-hidden="true" />
          Courant
        </button>
      </div>
    </header>
  );
}
