import { Repliable } from './Repliable';
import { LAYER_LABELS, type LayerKey, useUiStore } from '../store/uiStore';

/** Cases à cocher pour afficher / masquer chaque couche de la carte. */
export function LayerToggles() {
  const visible = useUiStore((s) => s.visibleLayers);
  const toggle = useUiStore((s) => s.toggleLayer);

  return (
    <Repliable id="couches" titre="Couches">
      <div role="group" aria-label="Couches affichées">
        {(Object.keys(LAYER_LABELS) as LayerKey[]).map((key) => (
          <label key={key} className="toggle">
            <input type="checkbox" checked={visible[key]} onChange={() => toggle(key)} />
            {LAYER_LABELS[key]}
          </label>
        ))}
      </div>
    </Repliable>
  );
}
