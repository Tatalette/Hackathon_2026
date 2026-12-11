/**
 * Bandeau du mode simulation, en haut de la carte : consigne de l'outil en cours (ou résultat
 * d'une action) et boutons Réinitialiser / Quitter ; les autres actions sont dans l'en-tête. Il se replie en pastille « Simulation » quelques
 * secondes après l'entrée (ou après que la souris l'a quitté) et se déplie au survol ; il reste
 * déplié tant qu'un outil (placer, déplacer, relier) attend un clic.
 */
import { useEffect, useRef, useState } from 'react';
import { useSimulationStore } from './store';

interface SimulationBarProps {
  onReinitialiser: () => void;
  onQuitter: () => void;
}

/** Délai avant repli, à l'entrée en simulation puis quand la souris quitte le bandeau. */
const REPLI_ENTREE_MS = 3500;
const REPLI_SORTIE_MS = 1200;
/** Durée d'affichage du résultat de la génération de groupes. */
const MESSAGE_MS = 3500;

export function SimulationBar({ onReinitialiser, onQuitter }: SimulationBarProps) {
  const outil = useSimulationStore((s) => s.outil);
  const [deplie, setDeplie] = useState(true);
  // Message d'une action (génération de groupes…) : bandeau ouvert le temps de le lire.
  const message = useSimulationStore((s) => s.notification);
  const notifier = useSimulationStore((s) => s.notifier);
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => notifier(null), MESSAGE_MS);
    return () => window.clearTimeout(t);
  }, [message, notifier]);
  const ref = useRef<HTMLDivElement>(null);
  const minuteur = useRef<number | undefined>(undefined);
  // Repli différé ; si la souris est encore dessus, on réessaie plus tard (l'événement de sortie
  // n'arrive pas toujours, par exemple après un téléchargement).
  const replierDans = (ms: number) => {
    window.clearTimeout(minuteur.current);
    minuteur.current = window.setTimeout(function essayer() {
      if (ref.current?.matches(':hover')) {
        minuteur.current = window.setTimeout(essayer, REPLI_SORTIE_MS);
      } else {
        setDeplie(false);
      }
    }, ms);
  };
  const deplier = () => {
    window.clearTimeout(minuteur.current);
    setDeplie(true);
  };
  useEffect(() => {
    replierDans(REPLI_ENTREE_MS);
    return () => window.clearTimeout(minuteur.current);
  }, []);

  const outilActif = outil.kind !== 'aucun';
  const ouvert = deplie || outilActif || message !== null;
  const consigne =
    message ??
    (outil.kind === 'aucun'
      ? 'Clic droit pour modifier le réseau'
      : outil.kind === 'relier'
        ? `Cliquez sur le poste ${outil.depuis === null ? 'de départ' : 'à relier'} · Échap pour annuler`
        : `Cliquez pour poser le ${outil.kind === 'deplacer' || outil.kind === 'placerPoste' ? 'poste' : 'groupe'} · Échap pour annuler`);
  return (
    <div
      ref={ref}
      className="sim-bar"
      role="status"
      data-replie={!ouvert || undefined}
      onMouseEnter={deplier}
      onMouseLeave={() => replierDans(REPLI_SORTIE_MS)}
      // Au clavier seulement : un clic, ou le retour du focus après un téléchargement, ne doit
      // pas garder le bandeau ouvert.
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) deplier();
      }}
      onBlur={() => replierDans(REPLI_SORTIE_MS)}
    >
      {/* Replié : une simple ligne jaune ; elle se déplie au survol. */}
      <span className="sim-bar__ligne" aria-hidden="true" />
      <span className="sim-bar__titre">
        <span className="sim-bar__point" aria-hidden="true" />
        Mode simulation
      </span>
      <span className="sim-bar__repliable" aria-hidden={!ouvert}>
        <span
          className="sim-bar__consigne"
          data-outil={outilActif || message !== null || undefined}
        >
          {consigne}
        </span>
        <button
          type="button"
          className="sim-bar__bouton"
          tabIndex={ouvert ? 0 : -1}
          onClick={onReinitialiser}
        >
          Réinitialiser
        </button>
        <button
          type="button"
          className="sim-bar__bouton sim-bar__bouton--quitter"
          tabIndex={ouvert ? 0 : -1}
          onClick={onQuitter}
        >
          Quitter
        </button>
      </span>
    </div>
  );
}
