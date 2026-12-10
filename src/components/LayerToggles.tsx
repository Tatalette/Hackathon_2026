import { LAYER_LABELS, type LayerKey, useUiStore } from '../store/uiStore';

/** Cases à cocher pour afficher / masquer chaque couche de la carte. */
export function LayerToggles() {
  const visible = useUiStore((s) => s.visibleLayers);
  const toggle = useUiStore((s) => s.toggleLayer);

  return (
    <fieldset className="panel">
      <legend className="panel__title">Couches</legend>
      {(Object.keys(LAYER_LABELS) as LayerKey[]).map((key) => (
        <label key={key} className="toggle">
          <input type="checkbox" checked={visible[key]} onChange={() => toggle(key)} />
          {LAYER_LABELS[key]}
        </label>
      ))}
    </fieldset>
  );
}
