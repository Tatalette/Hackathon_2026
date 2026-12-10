import { EXAGGERATION } from '../map/terrain/terrain3d';
import { useUiStore, type ViewMode } from '../store/uiStore';

interface ViewControlsProps {
  /** Hors ligne, la 3D se limite à incliner la carte : pas de relief à exagérer. */
  offline: boolean;
  /** Vrai pendant le calcul des altitudes du réseau. */
  terrainLoading: boolean;
  /** En mode simulation, la carte reste en 2D (édition à plat). */
  simulation: boolean;
}

const MODES: { id: ViewMode; label: string }[] = [
  { id: '2d', label: 'Plan 2D' },
  { id: '3d', label: 'Maquette 3D' },
];

/** Choix de la vue (2D à plat / 3D en relief) et réglage de l'exagération du relief. */
export function ViewControls({ offline, terrainLoading, simulation }: ViewControlsProps) {
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const exaggeration = useUiStore((s) => s.exaggeration);
  const setExaggeration = useUiStore((s) => s.setExaggeration);

  return (
    <section className="panel" aria-label="Vue">
      <h2 className="panel__title">Vue</h2>
      <div className="segmented" role="radiogroup">
        {MODES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={viewMode === id}
            disabled={simulation && id === '3d'}
            title={simulation && id === '3d' ? 'Indisponible en mode simulation' : undefined}
            className={viewMode === id ? 'segmented__item is-active' : 'segmented__item'}
            onClick={() => setViewMode(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {viewMode === '3d' && !offline && (
        <label className="slider">
          <span className="slider__label">
            Exagération du relief <strong>×{exaggeration}</strong>
          </span>
          <input
            type="range"
            min={EXAGGERATION.min}
            max={EXAGGERATION.max}
            step={EXAGGERATION.step}
            value={exaggeration}
            onChange={(e) => setExaggeration(Number(e.target.value))}
          />
        </label>
      )}

      {viewMode === '3d' && (
        <p className="panel__hint">
          {terrainLoading
            ? 'Calcul des altitudes du réseau…'
            : 'Clic droit + glisser : incliner et tourner. Boussole : revenir au nord.'}
        </p>
      )}
    </section>
  );
}
