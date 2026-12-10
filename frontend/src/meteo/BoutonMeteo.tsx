/**
 * Bouton Météo, au-dessus de « Calques » : affiche ou masque la météo sur la carte. Éclairé quand
 * la météo est affichée, assombri sinon.
 */
import { useMeteoStore } from './store';

export function BoutonMeteo() {
  const actif = useMeteoStore((s) => s.actif);
  const setActif = useMeteoStore((s) => s.setActif);
  return (
    <button
      type="button"
      className={actif ? 'bouton-meteo is-active' : 'bouton-meteo'}
      aria-pressed={actif}
      aria-label={actif ? 'Masquer la météo' : 'Afficher la météo'}
      title={actif ? 'Masquer la météo' : 'Afficher la météo'}
      onClick={() => setActif(!actif)}
    >
      <svg viewBox="0 0 48 40" aria-hidden="true">
        <g className="bouton-meteo__soleil">
          <circle cx="17" cy="15" r="7" />
          <path d="M17 2v4M17 24v4M4 15h4M26 15h4M7.8 5.8l2.8 2.8M23.4 21.4l2.8 2.8M7.8 24.2l2.8-2.8M23.4 8.6l2.8-2.8" />
        </g>
        <path
          className="bouton-meteo__nuage"
          d="M17 36h20a8 8 0 0 0 0-16 10.5 10.5 0 0 0-19.6-2.5A8.5 8.5 0 0 0 17 36z"
        />
      </svg>
      <span>Météo</span>
    </button>
  );
}
