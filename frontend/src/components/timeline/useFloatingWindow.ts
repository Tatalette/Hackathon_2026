/**
 * Comportement « fenêtre » de la timeline : déplacement par la barre de titre, redimensionnement
 * par les bords gauche / droit, maintien dans la zone de la carte. La position est relative au
 * conteneur parent (`.map-area`) ; `null` signifie « ancrée en bas » (position par défaut).
 */
import { type PointerEvent, type RefObject, useLayoutEffect, useState } from 'react';
import { type WindowGeometry, useUiStore } from '../../store/uiStore';

/** Largeur minimale : en dessous, la règle devient illisible. */
export const MIN_WIDTH_PX = 520;
/** Écart minimal avec les bords de la carte. */
const EDGE_PX = 8;

interface Size {
  width: number;
  height: number;
}

/** Garde la fenêtre entière dans le conteneur, même s'il rétrécit. */
export function clampGeometry(g: WindowGeometry, parent: Size, height: number): WindowGeometry {
  const width =
    g.width === null ? null : Math.min(Math.max(g.width, MIN_WIDTH_PX), parent.width - 2 * EDGE_PX);
  const w = width ?? 0;
  return {
    width,
    left: Math.min(Math.max(g.left, EDGE_PX), Math.max(EDGE_PX, parent.width - w - EDGE_PX)),
    top: Math.min(Math.max(g.top, EDGE_PX), Math.max(EDGE_PX, parent.height - height - EDGE_PX)),
  };
}

export function useFloatingWindow(ref: RefObject<HTMLElement | null>, resizable: boolean) {
  const geometry = useUiStore((s) => s.timelineGeometry);
  const setGeometry = useUiStore((s) => s.setTimelineGeometry);
  const [parentSize, setParentSize] = useState<Size | null>(null);
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState<'move' | 'resize' | null>(null);

  // Suit la taille de la carte et de la fenêtre ; ancrée en bas, la fenêtre réserve sa
  // hauteur pour les contrôles MapLibre (échelle, attribution) qui se placent au-dessus.
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const observer = new ResizeObserver(() => {
      setParentSize({ width: parent.clientWidth, height: parent.clientHeight });
      setHeight(el.offsetHeight);
    });
    observer.observe(el);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [ref]);

  const docked = geometry === null;
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    parent?.style.setProperty('--timeline-h', docked ? `${height}px` : '0px');
  }, [ref, docked, height]);

  /** Géométrie actuelle mesurée à l'écran (y compris quand la fenêtre est encore ancrée). */
  const measure = () => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return null;
    const r = el.getBoundingClientRect();
    const p = parent.getBoundingClientRect();
    return { r, p, parent: { width: p.width, height: p.height } };
  };

  /** Suit le pointeur jusqu'au relâchement, sur toute la page. */
  const track = (
    kind: 'move' | 'resize',
    onMove: (dx: number, dy: number) => void,
    e: PointerEvent,
  ) => {
    const x0 = e.clientX;
    const y0 = e.clientY;
    setActive(kind);
    const move = (ev: globalThis.PointerEvent) => onMove(ev.clientX - x0, ev.clientY - y0);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setActive(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const startMove = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const m = measure();
    if (!m) return;
    e.preventDefault();
    const left0 = m.r.left - m.p.left;
    const top0 = m.r.top - m.p.top;
    const width = resizable ? m.r.width : (geometry?.width ?? null);
    track(
      'move',
      (dx, dy) =>
        setGeometry(
          clampGeometry({ left: left0 + dx, top: top0 + dy, width }, m.parent, m.r.height),
        ),
      e,
    );
  };

  const startResize = (side: 'w' | 'e') => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const m = measure();
    if (!m) return;
    e.preventDefault();
    e.stopPropagation();
    const left0 = m.r.left - m.p.left;
    const top0 = m.r.top - m.p.top;
    const right0 = left0 + m.r.width;
    const maxWidth = m.p.width - 2 * EDGE_PX;
    track(
      'resize',
      (dx) => {
        if (side === 'e') {
          const width = Math.min(
            Math.max(m.r.width + dx, MIN_WIDTH_PX),
            m.p.width - EDGE_PX - left0,
          );
          setGeometry({ left: left0, top: top0, width });
        } else {
          const left = Math.min(Math.max(left0 + dx, EDGE_PX), right0 - MIN_WIDTH_PX);
          setGeometry({ left, top: top0, width: Math.min(right0 - left, maxWidth) });
        }
      },
      e,
    );
  };

  const dock = () => setGeometry(null);

  // Rendu : position libre, recalée si la carte a rétréci depuis.
  const placed = geometry && parentSize ? clampGeometry(geometry, parentSize, height) : geometry;
  const style = placed
    ? {
        left: placed.left,
        top: placed.top,
        right: 'auto',
        bottom: 'auto',
        transform: 'none',
        width: resizable && placed.width !== null ? placed.width : undefined,
      }
    : undefined;

  return { style, docked, active, startMove, startResize, dock };
}
