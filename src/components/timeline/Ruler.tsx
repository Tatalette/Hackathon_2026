import {
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DAY_MS,
  HOUR_MS,
  WEEK_MS,
  type Mark,
  type Span,
  type Tick,
  type TimelineZoom,
  buildTicks,
  clamp,
  formatHour,
  formatShortDate,
  moveMark,
  roundHour,
} from '../../utils/time';

interface RulerProps {
  /** Portion de la période représentée par la règle. */
  win: Span;
  /** Période complète de la série (bornes de la navigation au clavier). */
  period: Span;
  zoom: TimelineZoom;
  value: number;
  onChange: (ms: number) => void;
  onTogglePlay: () => void;
  /** Points d'entrée et de sortie du timelapse. */
  marks: Span;
  onMarksChange: (marks: Span) => void;
}

const MARK_LABELS: Record<Mark, string> = { start: 'Entrée', end: 'Sortie' };

/** Pourcentage horizontal d'une date dans la fenêtre. */
function pct(ms: number, win: Span): number {
  return ((ms - win.start) / (win.end - win.start)) * 100;
}

/** Largeur estimée d'un caractère des libellés (11 px) et espace minimal entre deux libellés. */
const LABEL_CHAR_PX = 6.2;
const LABEL_GAP_PX = 8;

/** Pas possibles entre deux libellés conservés (en jours, ou en mois au zoom « année »). */
const LABEL_STEPS = [1, 2, 3, 7, 14];

/**
 * Libellés à afficher pour une largeur de règle donnée. On garde un libellé sur `k`, à pas
 * régulier calé sur le calendrier (stable quand la règle défile), avec `k` choisi pour que les
 * libellés tiennent ; le 1er du mois est toujours prioritaire. Une dernière passe supprime
 * tout chevauchement résiduel (changement de mois, bord droit).
 */
function visibleLabels(ticks: Tick[], win: Span, widthPx: number, zoom: TimelineZoom): Set<number> {
  const shown = new Set<number>();
  if (widthPx <= 0) return shown;
  const labelled = ticks.filter((t) => t.label);
  const first = labelled[0];
  const second = labelled[1];
  if (!first) return shown;

  const pxPerMs = widthPx / (win.end - win.start);
  const spacingPx = second ? (second.ms - first.ms) * pxPerMs : widthPx;
  // Longueur usuelle (médiane) : les rares libellés plus longs (« 1 févr. ») sont gérés ensuite.
  const lengths = labelled.map((t) => t.label?.length ?? 0).sort((x, y) => x - y);
  const typical = lengths[Math.floor(lengths.length / 2)] ?? 0;
  const needed = 4 + typical * LABEL_CHAR_PX + LABEL_GAP_PX;
  const k = LABEL_STEPS.find((step) => step * spacingPx >= needed) ?? LABEL_STEPS.at(-1) ?? 1;

  const unitOf = (ms: number) =>
    zoom === 'annee' ? new Date(ms).getUTCMonth() : Math.floor(ms / DAY_MS);
  const isMonthStart = (t: Tick) => /\D/.test(t.label ?? '') && zoom === 'mois';
  const candidates = labelled.filter((t) => isMonthStart(t) || unitOf(t.ms) % k === 0);

  let lastRight = -Infinity;
  let lastMs: number | null = null;
  for (const t of candidates) {
    const x = t.ms === win.start ? 0 : (t.ms - win.start) * pxPerMs;
    const right = x + 4 + (t.label?.length ?? 0) * LABEL_CHAR_PX;
    if (right > widthPx) continue;
    if (x >= lastRight + LABEL_GAP_PX) {
      shown.add(t.ms);
    } else if (isMonthStart(t) && lastMs !== null) {
      shown.delete(lastMs);
      shown.add(t.ms);
    } else {
      continue;
    }
    lastRight = right;
    lastMs = t.ms;
  }
  return shown;
}
/**
 * Molette : la date avance proportionnellement au défilement (comme un glisser plus lent),
 * quel que soit le zoom. Un cran de souris (~100 px) déplace d'un quart de cette distance.
 */
const WHEEL_FACTOR = 0.25;
/** Hauteur d'une « ligne » de défilement quand le navigateur compte en lignes. */
const WHEEL_LINE_PX = 16;
/** Au-delà de ce délai, une rafale de molette est terminée. */
const WHEEL_BURST_MS = 250;

/**
 * Règle graduée cliquable et déplaçable, accessible au clavier (rôle ARIA `slider`) :
 * ← → une heure, Maj + ← → un jour, Pg préc. / Pg suiv. une semaine, Début / Fin,
 * Espace pour lancer ou arrêter la lecture. La molette fait défiler le temps en continu.
 * I et O placent l'entrée et la sortie du timelapse sur la date courante ; les deux drapeaux
 * se déplacent aussi à la souris (au jour près).
 */
export function Ruler({
  win,
  period,
  zoom,
  value,
  onChange,
  onTogglePlay,
  marks,
  onMarksChange,
}: RulerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  /** Molette : distance accumulée (ms) et dernière date émise, pour enchaîner sans à-coups. */
  const wheel = useRef({ acc: 0, target: 0, at: 0 });
  /** Derniers points connus, lus pendant un glisser de drapeau (avant le nouveau rendu). */
  const marksRef = useRef(marks);
  useLayoutEffect(() => {
    marksRef.current = marks;
  }, [marks]);
  const ticks = useMemo(() => buildTicks(win, zoom), [win, zoom]);
  // Largeur de la règle (la fenêtre de la timeline est redimensionnable).
  const [widthPx, setWidthPx] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidthPx(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const labels = useMemo(
    () => visibleLabels(ticks, win, widthPx, zoom),
    [ticks, win, widthPx, zoom],
  );

  /**
   * Date sous le pointeur. Hors de la règle (pointeur capturé pendant un glisser), le rapport
   * dépasse 0–1 : la date sort de la fenêtre, qui la suit et défile donc vers ce bord.
   */
  const msAt = (clientX: number, outside: boolean): number => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return value;
    const raw = (clientX - rect.left) / rect.width;
    const ratio = outside ? raw : clamp(raw, 0, 1);
    return clamp(roundHour(win.start + ratio * (win.end - win.start)), period.start, period.end);
  };

  const setDrag = (on: boolean) => {
    draggingRef.current = on;
    setDragging(on);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    setDrag(true);
    setHover(null);
    onChange(msAt(e.clientX, false));
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) onChange(msAt(e.clientX, true));
    else setHover(msAt(e.clientX, false));
  };

  const endDrag = () => {
    if (draggingRef.current) setDrag(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = {
      ArrowRight: e.shiftKey ? DAY_MS : HOUR_MS,
      ArrowUp: e.shiftKey ? DAY_MS : HOUR_MS,
      ArrowLeft: -(e.shiftKey ? DAY_MS : HOUR_MS),
      ArrowDown: -(e.shiftKey ? DAY_MS : HOUR_MS),
      PageUp: WEEK_MS,
      PageDown: -WEEK_MS,
    };
    let next: number | null = null;
    if (e.key in steps) next = value + (steps[e.key] ?? 0);
    else if (e.key === 'Home') next = period.start;
    else if (e.key === 'End') next = period.end;
    else if (e.key === 'i' || e.key === 'o') {
      e.preventDefault();
      onMarksChange(moveMark(marks, e.key === 'i' ? 'start' : 'end', value, period));
      return;
    } else if (e.key === ' ') {
      e.preventDefault();
      onTogglePlay();
      return;
    }
    if (next === null) return;
    e.preventDefault();
    onChange(clamp(next, period.start, period.end));
  };

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const rect = ref.current?.getBoundingClientRect();
    const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!rect || rect.width === 0 || raw === 0) return;
    const px = e.deltaMode === 1 ? raw * WHEEL_LINE_PX : raw;
    const msPerPx = (win.end - win.start) / rect.width;

    // Les événements d'une même rafale arrivent avant le nouveau rendu : on part de la
    // dernière date émise, et on accumule les fractions d'heure au lieu de les perdre.
    const w = wheel.current;
    if (e.timeStamp - w.at > WHEEL_BURST_MS) {
      w.acc = 0;
      w.target = value;
    }
    w.at = e.timeStamp;
    w.acc += px * msPerPx * WHEEL_FACTOR;
    const hours = Math.trunc(w.acc / HOUR_MS);
    if (hours === 0) return;
    w.acc -= hours * HOUR_MS;
    w.target = clamp(w.target + hours * HOUR_MS, period.start, period.end);
    onChange(w.target);
  };

  /** Glisser d'un drapeau : la date est arrondie au jour. */
  const onMarkPointerDown = (which: Mark) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setHover(null);
    const move = (ev: globalThis.PointerEvent) => {
      const t = Math.round(msAt(ev.clientX, false) / DAY_MS) * DAY_MS;
      onMarksChange(moveMark(marksRef.current, which, t, period));
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const valuePct = clamp(pct(value, win), 0, 100);
  const valueText = `${formatShortDate(value)} à ${formatHour(value)}`;

  return (
    <div
      ref={ref}
      className={`ruler${dragging ? ' ruler--dragging' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="Date consultée"
      aria-valuemin={period.start}
      aria-valuemax={period.end}
      aria-valuenow={value}
      aria-valuetext={valueText}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => setHover(null)}
      onKeyDown={onKeyDown}
      onWheel={onWheel}
    >
      <div
        className="ruler__band"
        style={{
          left: `${pct(marks.start, win)}%`,
          width: `${pct(marks.end, win) - pct(marks.start, win)}%`,
        }}
      />
      <div className="ruler__track">
        <div
          className="ruler__range"
          style={{
            left: `${pct(marks.start, win)}%`,
            width: `${pct(marks.end, win) - pct(marks.start, win)}%`,
          }}
        />
      </div>

      {ticks.map((t) => {
        const left = pct(t.ms, win);
        return (
          <div
            key={t.ms}
            className={`ruler__tick ruler__tick--${t.level}`}
            style={{ left: `${left}%` }}
          >
            {labels.has(t.ms) && <span className="ruler__label">{t.label}</span>}
          </div>
        );
      })}

      {hover !== null && !dragging && (
        <div className="ruler__ghost" style={{ left: `${pct(hover, win)}%` }}>
          <span className="ruler__bubble ruler__bubble--ghost">
            {formatShortDate(hover)} · {formatHour(hover)}
          </span>
        </div>
      )}

      {(['start', 'end'] as const).map((which) => (
        <div
          key={which}
          className={`ruler__mark ruler__mark--${which}`}
          style={{ left: `${pct(marks[which], win)}%` }}
          onPointerDown={onMarkPointerDown(which)}
          onPointerMove={(e) => e.stopPropagation()}
          title={`${MARK_LABELS[which]} : ${formatShortDate(marks[which])} (glisser pour déplacer, touche ${which === 'start' ? 'I' : 'O'})`}
          aria-hidden="true"
        >
          <span className="ruler__flag">{which === 'start' ? 'E' : 'S'}</span>
        </div>
      ))}

      <div className="ruler__thumb" style={{ left: `${valuePct}%` }}>
        <span className="ruler__knob" />
        {dragging && (
          <span className="ruler__bubble">
            {formatShortDate(value)} · {formatHour(value)}
          </span>
        )}
      </div>
    </div>
  );
}
