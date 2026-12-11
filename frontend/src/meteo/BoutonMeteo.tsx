/**
 * Bouton Météo, au-dessus de « Calques » : affiche ou masque la météo sur la carte. Éclairé quand
 * la météo est affichée, assombri sinon.
 *
 * Météo affichée : à sa droite, « Orage (démo) » passe de la prévision Open-Meteo au scénario
 * d'orage fictif. Les heures de l'orage défilent alors en boucle (une heure toutes les 1,5 s) :
 * l'orage traverse l'île et les ouvrages menacés apparaissent sur son passage.
 */
import { useEffect } from 'react';
import { useMeteoTrajectoires } from '../api/queries';
import { useMeteoStore } from './store';
import { useMeteo } from './useMeteo';

/** Lecture du scénario : une heure défile en 1,5 s. */
const SECONDES_PAR_HEURE = 1.5;
/** Pendant la lecture, au plus 30 mises à jour par seconde. */
const INTERVALLE_LECTURE_MS = 1000 / 30;
const HEURE_MS = 3_600_000;

/** Lecture en boucle des heures de l'orage du scénario (à défaut, de tout le scénario). */
function useLectureScenario() {
  const { actif, source, bornes } = useMeteo();
  const scenario = actif && source === 'scenario';
  const trajectoires = useMeteoTrajectoires('scenario', scenario).data;
  const phenomenes = trajectoires?.features.map((f) => f.properties) ?? [];
  const debutOrage = Math.min(...phenomenes.map((p) => new Date(p.debut).getTime()));
  const finOrage = Math.max(...phenomenes.map((p) => new Date(p.fin).getTime()));
  const debut =
    bornes && Number.isFinite(debutOrage) ? Math.max(bornes.debut, debutOrage) : bornes?.debut;
  const fin = bornes && Number.isFinite(finOrage) ? Math.min(bornes.fin, finOrage) : bornes?.fin;
  useEffect(() => {
    if (!scenario || debut === undefined || fin === undefined || fin <= debut) return;
    const { setHeure } = useMeteoStore.getState();
    const depart = useMeteoStore.getState().heure;
    if (depart === null || depart < debut || depart > fin) setHeure(debut);
    let id = 0;
    let dernier = performance.now();
    const boucle = (maintenant: number) => {
      id = requestAnimationFrame(boucle);
      if (maintenant - dernier < INTERVALLE_LECTURE_MS) return;
      const courant = useMeteoStore.getState().heure ?? debut;
      const suivant = courant + ((maintenant - dernier) / 1000 / SECONDES_PAR_HEURE) * HEURE_MS;
      dernier = maintenant;
      setHeure(suivant > fin ? debut : suivant);
    };
    id = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(id);
  }, [scenario, debut, fin]);
}

export function BoutonMeteo() {
  const actif = useMeteoStore((s) => s.actif);
  const setActif = useMeteoStore((s) => s.setActif);
  const source = useMeteoStore((s) => s.source);
  const setSource = useMeteoStore((s) => s.setSource);
  const scenario = source === 'scenario';
  useLectureScenario();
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
              : "Scénario d'orage fictif (démonstration) : l'orage traverse l'île en boucle"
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
