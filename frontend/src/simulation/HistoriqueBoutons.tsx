/** Boutons Annuler / Rétablir du mode simulation (en-tête), grisés quand rien à faire. */
import { useSimulationStore } from './store';

export function HistoriqueBoutons() {
  const peutAnnuler = useSimulationStore((s) => s.passe.length > 0);
  const peutRetablir = useSimulationStore((s) => s.futur.length > 0);
  const annuler = useSimulationStore((s) => s.annuler);
  const retablir = useSimulationStore((s) => s.retablir);
  return (
    <span className="historique" role="group" aria-label="Historique de la simulation">
      <button
        type="button"
        className="oeil"
        aria-label="Annuler"
        title="Annuler (Ctrl+Z)"
        disabled={!peutAnnuler}
        onClick={annuler}
      >
        <Fleche />
      </button>
      <button
        type="button"
        className="oeil"
        aria-label="Rétablir"
        title="Rétablir (Ctrl+Y)"
        disabled={!peutRetablir}
        onClick={retablir}
      >
        <Fleche miroir />
      </button>
    </span>
  );
}

function Fleche({ miroir = false }: { miroir?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      aria-hidden="true"
      focusable="false"
      style={miroir ? { transform: 'scaleX(-1)' } : undefined}
    >
      <path
        d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
