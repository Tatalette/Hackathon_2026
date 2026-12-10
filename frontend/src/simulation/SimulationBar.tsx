/**
 * Bandeau du mode simulation, en haut de la carte : rappel que les modifications restent
 * locales, consigne de l'outil en cours, et boutons Réinitialiser / Quitter.
 */
import { useSimulationStore } from './store';

interface SimulationBarProps {
  onReinitialiser: () => void;
  onQuitter: () => void;
}

export function SimulationBar({ onReinitialiser, onQuitter }: SimulationBarProps) {
  const outil = useSimulationStore((s) => s.outil);
  const consigne =
    outil.kind === 'deplacer'
      ? 'Cliquez pour poser le poste · Échap pour annuler'
      : outil.kind === 'relier'
        ? 'Cliquez sur le poste à relier · Échap pour annuler'
        : 'Clic droit pour modifier le réseau';
  return (
    <div className="sim-bar" role="status">
      <span className="sim-bar__titre">
        <span className="sim-bar__point" aria-hidden="true" />
        Mode simulation
      </span>
      <span className="sim-bar__consigne" data-outil={outil.kind !== 'aucun' || undefined}>
        {consigne}
      </span>
      <button type="button" className="sim-bar__bouton" onClick={onReinitialiser}>
        Réinitialiser
      </button>
      <button
        type="button"
        className="sim-bar__bouton sim-bar__bouton--quitter"
        onClick={onQuitter}
      >
        Quitter
      </button>
    </div>
  );
}
