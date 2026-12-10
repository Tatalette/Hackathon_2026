import { BASEMAPS, type BaseMapId } from '../map/basemaps';
import { useUiStore } from '../store/uiStore';

interface BaseMapSwitcherProps {
  /** Désactive le choix quand seul le fond hors ligne est disponible. */
  offline: boolean;
}

/** Choix du fond de carte (boutons exclusifs). */
export function BaseMapSwitcher({ offline }: BaseMapSwitcherProps) {
  const current = useUiStore((s) => s.baseMap);
  const setBaseMap = useUiStore((s) => s.setBaseMap);

  return (
    <section className="panel" aria-label="Fond de carte">
      <h2 className="panel__title">Fond de carte</h2>
      <div className="segmented" role="radiogroup">
        {(Object.keys(BASEMAPS) as BaseMapId[]).map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={current === id}
            className={current === id ? 'segmented__item is-active' : 'segmented__item'}
            disabled={offline}
            onClick={() => setBaseMap(id)}
          >
            {BASEMAPS[id].label}
          </button>
        ))}
      </div>
      {offline && <p className="panel__hint">Relief injoignable : fond simplifié hors ligne.</p>}
    </section>
  );
}
