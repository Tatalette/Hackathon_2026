/**
 * Clic droit sur une ligne en mode normal : formulaire de consignation sous la souris.
 * Se ferme par Échap, un clic ailleurs, « Annuler » ou une fois la consignation enregistrée.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ConsignationForm } from './ConsignationForm';

/** Marge minimale entre le menu et le bord de la fenêtre (px). */
const MARGE_PX = 8;

export function ConsignationMenu({
  x,
  y,
  ligneId,
  titre,
  onFermer,
}: {
  x: number;
  y: number;
  ligneId: string;
  titre: string;
  onFermer: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Ouvert sous la souris, mais gardé dans la fenêtre.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(MARGE_PX, Math.min(x, window.innerWidth - width - MARGE_PX));
    const top = Math.max(MARGE_PX, Math.min(y, window.innerHeight - height - MARGE_PX));
    setPos((p) => (p.left === left && p.top === top ? p : { left, top }));
  }, [x, y]);

  useEffect(() => {
    const dehors = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onFermer();
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFermer();
    };
    document.addEventListener('pointerdown', dehors, true);
    document.addEventListener('keydown', echap);
    return () => {
      document.removeEventListener('pointerdown', dehors, true);
      document.removeEventListener('keydown', echap);
    };
  }, [onFermer]);

  return (
    <div
      ref={ref}
      className="sim-menu"
      role="dialog"
      aria-label={titre}
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      <ConsignationForm ligneId={ligneId} titre={titre} onFermer={onFermer} />
    </div>
  );
}
