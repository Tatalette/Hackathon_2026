/**
 * Bouton Météo, au-dessus de « Calques » : affiche ou masque la météo sur la carte. Éclairé quand
 * la météo est affichée, assombri sinon.
 *
 * Météo affichée : à sa droite, « Orage (démo) » passe de la prévision Open-Meteo au scénario
 * d'orage fictif. L'orage suit alors l'heure de la timeline : à 19 h (quel que soit le jour), il
 * est à sa position de 19 h. Il avance avec les pas Précédent / Suivant et avec la lecture, et
 * les ouvrages menacés apparaissent sur son passage.
 */
import { useEffect } from 'react';
import { useUiStore } from '../store/uiStore';
import { useMeteoStore } from './store';
import { heureScenario, useMeteo } from './useMeteo';

/** Scénario d'orage affiché : l'heure météo suit l'heure de la timeline. */
function useOrageSurLaTimeline() {
  const { actif, source, bornes } = useMeteo();
  const scenario = actif && source === 'scenario';
  const datetime = useUiStore((s) => s.datetime);
  const debut = bornes?.debut;
  useEffect(() => {
    if (!scenario || debut === undefined || !datetime) return;
    // Heure du jour lue dans la date ISO naïve de la timeline (« AAAA-MM-JJTHH:… »).
    const heureDuJour = Number(datetime.slice(11, 13));
    useMeteoStore.getState().setHeure(heureScenario(debut, heureDuJour));
  }, [scenario, debut, datetime]);
}

export function BoutonMeteo() {
  const actif = useMeteoStore((s) => s.actif);
  const setActif = useMeteoStore((s) => s.setActif);
  const source = useMeteoStore((s) => s.source);
  const setSource = useMeteoStore((s) => s.setSource);
  const scenario = source === 'scenario';
  useOrageSurLaTimeline();
  return (
    <div className="bouton-meteo__ligne">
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
      {actif && (
        <button
          type="button"
          className={scenario ? 'bouton-orage is-active' : 'bouton-orage'}
          aria-pressed={scenario}
          aria-label={scenario ? 'Revenir à la prévision' : "Afficher le scénario d'orage (démo)"}
          title={
            scenario
              ? "Scénario d'orage fictif en cours : revenir à la prévision Open-Meteo"
              : "Scénario d'orage fictif (démonstration) : l'orage suit l'heure de la timeline"
          }
          onClick={() => setSource(scenario ? 'prevision' : 'scenario')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
          </svg>
          <span>Orage (démo)</span>
        </button>
      )}
    </div>
  );
}
