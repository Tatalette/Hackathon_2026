import vignettePlan from '../assets/fond-plan.jpg';
import vignetteSatellite from '../assets/fond-satellite.jpg';
import { EXAGGERATION } from '../map/terrain/terrain3d';
import { BoutonMeteo } from '../meteo/BoutonMeteo';
import { useUiStore } from '../store/uiStore';
import { Bascule } from './Bascule';

interface ReglagesCarteProps {
  /** Hors ligne : fond simplifié imposé, et la 3D se limite à incliner la carte. */
  offline: boolean;
  /** Vrai pendant le calcul des altitudes du réseau. */
  terrainLoading: boolean;
  /** En mode simulation, la carte reste en 2D (édition à plat). */
  simulation: boolean;
}

/**
 * Réglages posés en bas à gauche de la carte : le bouton Météo au-dessus du bouton « Calques »
 * (aperçu de l'autre fond, un clic bascule de l'un à l'autre) et, à côté, l'interrupteur 2D / 3D
 * avec l'exagération du relief en 3D.
 */
export function ReglagesCarte({ offline, terrainLoading, simulation }: ReglagesCarteProps) {
  const baseMap = useUiStore((s) => s.baseMap);
  const setBaseMap = useUiStore((s) => s.setBaseMap);
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const exaggeration = useUiStore((s) => s.exaggeration);
  const setExaggeration = useUiStore((s) => s.setExaggeration);

  const satellite = baseMap === 'naturel';
  const cible = satellite ? 'plan' : 'satellite';
  const aide3d = terrainLoading
    ? 'Calcul des altitudes du réseau…'
    : 'Clic droit + glisser : incliner et tourner. Boussole : revenir au nord.';

  return (
    <div className="reglages-carte">
      <div className="reglages-carte__pile">
        <BoutonMeteo />
        <button
          type="button"
          className="calques"
          onClick={() => setBaseMap(satellite ? 'technique' : 'naturel')}
          disabled={offline}
          aria-label={`Calques : passer au fond ${cible}`}
          title={
            offline ? 'Relief injoignable : fond simplifié hors ligne.' : `Passer au fond ${cible}`
          }
        >
          <img
            className="calques__apercu"
            src={satellite ? vignettePlan : vignetteSatellite}
            alt=""
            width={80}
            height={80}
          />
          <span className="calques__libelle">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 2.5 8 12 13l9.5-5z" />
              <path d="m2.5 12 9.5 5 9.5-5M2.5 16l9.5 5 9.5-5" />
            </svg>
            Calques
          </span>
        </button>
      </div>

      <div
        className="reglages-carte__vue"
        title={
          simulation
            ? 'Vue 3D indisponible en mode simulation'
            : viewMode === '3d'
              ? aide3d
              : undefined
        }
      >
        <Bascule
          label="Maquette 3D"
          gauche="2D"
          droite="3D"
          actif={viewMode === '3d'}
          onChange={(on) => setViewMode(on ? '3d' : '2d')}
          disabled={simulation}
        />
        {viewMode === '3d' && !offline && (
          <label className="reglages-carte__relief">
            <span>
              Relief <strong>×{exaggeration}</strong>
            </span>
            <input
              type="range"
              min={EXAGGERATION.min}
              max={EXAGGERATION.max}
              step={EXAGGERATION.step}
              value={exaggeration}
              onChange={(e) => setExaggeration(Number(e.target.value))}
              aria-label="Exagération du relief"
            />
          </label>
        )}
        {viewMode === '3d' && terrainLoading && (
          <span className="reglages-carte__etat" role="status">
            Calcul des altitudes…
          </span>
        )}
      </div>
    </div>
  );
}
