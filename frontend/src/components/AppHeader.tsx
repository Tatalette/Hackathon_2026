import logoEdf from '../assets/logo-edf.png';
import { useUiStore } from '../store/uiStore';

interface AppHeaderProps {
  offlineMap: boolean;
  /** Mode simulation actif (réseau modifiable localement). */
  simulation: boolean;
  /** Entrée / sortie du mode simulation ; absent tant que le réseau n'est pas chargé. */
  onSimulation?: () => void;
}

/**
 * Bandeau supérieur : logo EDF et titre, indicateur hors ligne, affichage des widgets et du chat.
 */
export function AppHeader({ offlineMap, simulation, onSimulation }: AppHeaderProps) {
  const courantOpen = useUiStore((s) => s.courantOpen);
  const setCourantOpen = useUiStore((s) => s.setCourantOpen);
  const widgetsOpen = useUiStore((s) => s.widgetsOpen);
  const setWidgetsOpen = useUiStore((s) => s.setWidgetsOpen);
  const masquee = useUiStore((s) => s.interfaceMasquee);
  const setMasquee = useUiStore((s) => s.setInterfaceMasquee);
  return (
    <header className="app-header">
      <div className="app-header__marque">
        <img className="app-header__logo" src={logoEdf} alt="EDF" />
        <h1>
          Réseau HTB Corse
          <span className="app-header__sous-titre">Analyse N-1</span>
        </h1>
      </div>
      <div className="app-header__badges">
        {offlineMap && <span className="badge">Fond de carte hors ligne</span>}
        <button
          type="button"
          className="oeil"
          aria-pressed={masquee}
          aria-label="Masquer l’interface (seule la timeline reste)"
          title={masquee ? 'Afficher l’interface' : 'Masquer l’interface'}
          onClick={() => setMasquee(!masquee)}
        >
          {masquee ? <OeilBarre /> : <Oeil />}
        </button>
        {!masquee && (
          <>
            <button
              type="button"
              className="courant-ouvrir courant-ouvrir--neutre sim-ouvrir"
              aria-pressed={simulation}
              disabled={!onSimulation}
              title={
                simulation
                  ? 'Quitter la simulation (le réseau réel réapparaît)'
                  : 'Modifier le réseau localement : ajouter, déplacer, relier ou supprimer des postes et des lignes'
              }
              onClick={onSimulation}
            >
              Simulation
            </button>
            <button
              type="button"
              className="courant-ouvrir courant-ouvrir--neutre"
              aria-pressed={widgetsOpen}
              onClick={() => setWidgetsOpen(!widgetsOpen)}
            >
              Panneaux
            </button>
            <button
              type="button"
              className="courant-ouvrir"
              aria-pressed={courantOpen}
              onClick={() => setCourantOpen(!courantOpen)}
            >
              <span className="courant-ouvrir__point" aria-hidden="true" />
              Chat
            </button>
          </>
        )}
      </div>
    </header>
  );
}

function Oeil() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function OeilBarre() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M3 3l18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
