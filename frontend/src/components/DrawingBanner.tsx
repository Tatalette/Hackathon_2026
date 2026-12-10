import { useUiStore } from '../store/uiStore';

export function DrawingBanner() {
  const drawing = useUiStore((s) => s.lineDrawing);
  const cancel = useUiStore((s) => s.cancelLineDrawing);

  if (!drawing) return null;

  return (
    <div className="drawing-banner">
      <span>
        Tracé de ligne {drawing.type.toUpperCase()} — clic droit pour choisir le point d'arrivée
      </span>
      <button className="drawing-banner__cancel" onClick={cancel}>
        Annuler
      </button>
    </div>
  );
}
