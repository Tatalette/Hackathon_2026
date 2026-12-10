import logoEdf from '../assets/logo-edf.png';
import { useState } from 'react';
import { capturerCarte } from '../map/capture';
import { HistoriqueBoutons } from '../simulation/HistoriqueBoutons';
import { useUiStore } from '../store/uiStore';
import { horodatage, telecharger } from '../utils/telecharger';

interface AppHeaderProps {
  offlineMap: boolean;
  /** Mode simulation actif (réseau modifiable localement). */
  simulation: boolean;
  /** Entrée / sortie du mode simulation ; absent tant que le réseau n'est pas chargé. */
  onSimulation?: () => void;
  /** Export CSV de la simulation ; fourni seulement en mode simulation. */
  onExporter?: () => void;
  /** Génération de groupes électrogènes fictifs ; fournie seulement en mode simulation. */
  onGenererGroupes?: () => void;
}

/**
 * Bandeau supérieur : logo EDF et titre, indicateur hors ligne, affichage des widgets et du chat.
 */
export function AppHeader({
  offlineMap,
  simulation,
  onSimulation,
  onExporter,
  onGenererGroupes,
}: AppHeaderProps) {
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
        {simulation && <HistoriqueBoutons />}
        {onGenererGroupes && (
          <button
            type="button"
            className="oeil oeil--texte"
            title="Générer un groupe électrogène fictif près de chaque poste non alimenté ou à risque N-1 (Maj+G). G seul : placer un groupe sous la souris"
            onClick={onGenererGroupes}
          >
            <Eclair />
            Générer des groupes
          </button>
        )}
        {onExporter && (
          <button
            type="button"
            className="oeil oeil--texte"
            aria-label="Exporter la simulation (CSV)"
            title="Exporter les postes, lignes et groupes électrogènes de la simulation (CSV)"
            onClick={onExporter}
          >
            <Telechargement />
            CSV
          </button>
        )}
        <BoutonCapture />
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

/** Capture PNG de la carte seule (sans widgets ni panneaux). */
function BoutonCapture() {
  const datetime = useUiStore((s) => s.datetime);
  const [enCours, setEnCours] = useState(false);
  return (
    <button
      type="button"
      className="oeil"
      aria-label="Capture de la carte (PNG)"
      title="Capture de la carte seule, sans l’interface (PNG)"
      disabled={enCours}
      onClick={() => {
        setEnCours(true);
        void capturerCarte()
          .then((png) => {
            if (png) telecharger(png, `carte-reseau_${horodatage(datetime)}.png`);
          })
          .finally(() => setEnCours(false));
      }}
    >
      <Appareil />
    </button>
  );
}

function Eclair() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">
      <path
        d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Telechargement() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Appareil() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="13" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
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
