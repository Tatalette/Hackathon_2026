import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import { DAY_MS, HOUR_MS, type Span, clamp, formatHour, formatShortDate } from '../../utils/time';

interface HourSliderProps {
  value: number;
  /** Période de la série : les heures hors période ne sont pas atteignables. */
  period: Span;
  onChange: (ms: number) => void;
  onTogglePlay: () => void;
  /** Obscurité (0 à 1) à une date : les heures de nuit sont teintées sur la règle. */
  nightAt?: (ms: number) => number;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** Largeur minimale réservée à un libellé « 00:00 ». */
const LABEL_PX = 42;
/** Pas possibles entre deux libellés affichés, en heures. */
const LABEL_STEPS = [1, 2, 3, 4, 6];

const pctOf = (hour: number) => (hour / 23) * 100;

/**
 * Les 24 heures du jour affiché sur une règle. Le curseur suit le pointeur sans retard et
 * se cale sur l'heure la plus proche ; ← → changent d'heure (en passant au jour voisin),
 * Début / Fin vont à 00:00 / 23:00, Espace lance ou arrête la lecture.
 */
export function HourSlider({ value, period, onChange, onTogglePlay, nightAt }: HourSliderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [dragPct, setDragPct] = useState<number | null>(null);
  const [widthPx, setWidthPx] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidthPx(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const dayStart = Math.floor(value / DAY_MS) * DAY_MS;
  const hour = Math.floor((value - dayStart) / HOUR_MS);
  const pick = (ms: number) => {
    const next = clamp(ms, period.start, period.end);
    if (next !== value) onChange(next);
  };

  const labelStep =
    LABEL_STEPS.find((s) => (widthPx / 23) * s >= LABEL_PX) ?? LABEL_STEPS.at(-1) ?? 1;

  const follow = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    setDragPct(ratio * 100);
    pick(dayStart + Math.round(ratio * 23) * HOUR_MS);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    follow(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragPct !== null) follow(e.clientX);
  };
  const endDrag = () => setDragPct(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const targets: Record<string, number> = {
      ArrowLeft: value - HOUR_MS,
      ArrowDown: value - HOUR_MS,
      ArrowRight: value + HOUR_MS,
      ArrowUp: value + HOUR_MS,
      Home: dayStart,
      End: dayStart + 23 * HOUR_MS,
    };
    if (e.key === ' ') {
      e.preventDefault();
      onTogglePlay();
      return;
    }
    const target = targets[e.key];
    if (target === undefined) return;
    e.preventDefault();
    pick(target);
  };

  const thumbPct = dragPct ?? pctOf(hour);
  // Nuit sur la règle : un dégradé qui suit l'obscurité heure par heure (crépuscules compris).
  const nightGradient = nightAt
    ? `linear-gradient(to right, ${HOURS.map(
        (h) =>
          `rgb(4 12 40 / ${(0.9 * nightAt(dayStart + h * HOUR_MS)).toFixed(2)}) ${pctOf(h).toFixed(2)}%`,
      ).join(', ')})`
    : undefined;
  const isNight = nightAt ? nightAt(value) > 0.5 : false;
  const reachable = (h: number) => {
    const t = dayStart + h * HOUR_MS;
    return t >= period.start && t <= period.end;
  };

  return (
    <div className={`hour-slider${dragPct !== null ? ' hour-slider--dragging' : ''}`}>
      <div
        ref={ref}
        className="hour-slider__track"
        role="slider"
        tabIndex={0}
        aria-label="Heure"
        aria-valuemin={0}
        aria-valuemax={23}
        aria-valuenow={hour}
        aria-valuetext={`${formatShortDate(value)} à ${formatHour(value)}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        <div className="hour-slider__rail">
          {nightGradient && (
            <div className="hour-slider__night" style={{ backgroundImage: nightGradient }} />
          )}
        </div>
        {HOURS.map((h) => (
          <span
            key={h}
            className={`hour-slider__tick${h % labelStep === 0 ? ' hour-slider__tick--major' : ''}${reachable(h) ? '' : ' hour-slider__tick--off'}`}
            style={{ left: `${pctOf(h)}%` }}
          />
        ))}
        {/* Une clé par jour : au passage de 23:00 à 00:00, le curseur saute sans glisser à rebours. */}
        <div
          key={Math.floor(value / DAY_MS)}
          className="hour-slider__thumb"
          style={{ left: `${thumbPct}%` }}
        >
          <span className={`hour-slider__bubble${isNight ? ' hour-slider__bubble--night' : ''}`}>
            {isNight && <span aria-hidden="true">☾ </span>}
            {formatHour(value)}
          </span>
        </div>
      </div>
      <div className="hour-slider__labels" aria-hidden="true">
        {HOURS.filter((h) => h % labelStep === 0).map((h) => (
          <button
            key={h}
            type="button"
            tabIndex={-1}
            className="hour-slider__label"
            aria-pressed={h === hour}
            disabled={!reachable(h)}
            style={{ left: `${pctOf(h)}%` }}
            onClick={() => pick(dayStart + h * HOUR_MS)}
          >
            {String(h).padStart(2, '0')}:00
          </button>
        ))}
      </div>
    </div>
  );
}
