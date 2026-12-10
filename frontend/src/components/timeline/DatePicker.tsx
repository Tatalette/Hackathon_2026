import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import {
  MONTH_LABELS,
  type Span,
  clamp,
  clampToPeriods,
  daysInMonth,
  formatShortDate,
  partsOf,
  weekdayInitial,
  withParts,
  yearSpan,
  yearsOf,
} from '../../utils/time';
import { useJoursConsignes } from '../../api/queries';
import { Icon } from './icons';
import { useMenu } from './useMenu';

interface DatePickerProps {
  value: number;
  /** Périodes couvertes (historique, prévision) : rien ne peut être choisi en dehors. */
  periods: readonly Span[];
  onChange: (ms: number) => void;
}

interface PartProps {
  value: number;
  periods: readonly Span[];
  onPick: (ms: number) => void;
}

const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' });

const covered = (ms: number, periods: readonly Span[]) =>
  periods.some((p) => ms >= p.start && ms <= p.end);

/**
 * Choix d'une date : l'année avec ses flèches (ou son menu), le mois sur un slider couvrant
 * l'année, le jour dans un menu qui se déroule de droite à gauche. L'heure se règle avec les
 * boutons pas à pas de la timeline.
 */
export function DatePicker({ value, periods, onChange }: DatePickerProps) {
  const pick = (ms: number) => onChange(clampToPeriods(ms, periods));
  return (
    <div className="date-picker">
      <YearSelector value={value} periods={periods} onPick={pick} />
      <div className="date-picker__main">
        <MonthSlider value={value} periods={periods} onPick={pick} />
        <DayMenu value={value} periods={periods} onPick={pick} />
      </div>
    </div>
  );
}

/** Dans un menu : les flèches déplacent le focus entre les boutons actifs. */
function moveFocus(e: KeyboardEvent<HTMLElement>, horizontal: boolean) {
  const keys = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowDown', 'ArrowUp'];
  const dir = keys.indexOf(e.key);
  if (dir < 0) return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  items[clamp(i + (dir === 0 ? -1 : 1), 0, items.length - 1)]?.focus();
}

/** ‹ 2025 › : flèches pour l'année voisine, clic sur l'année pour un menu vers le haut. */
function YearSelector({ value, periods, onPick }: PartProps) {
  const { open, setOpen, ref } = useMenu();
  const listRef = useRef<HTMLDivElement>(null);
  const year = partsOf(value).year;
  const years = yearsOf(periods);
  const index = years.indexOf(year);
  const prev = years[index - 1];
  const next = years[index + 1];

  const goYear = (y: number) => onPick(withParts(value, { year: y }));

  useLayoutEffect(() => {
    if (open) listRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
  }, [open]);

  return (
    <div className="year-select" ref={ref}>
      <button
        type="button"
        className="year-select__arrow"
        aria-label={prev === undefined ? 'Pas d’année précédente' : `Année ${prev}`}
        disabled={prev === undefined}
        onClick={() => prev !== undefined && goYear(prev)}
      >
        <Icon name="prev" />
      </button>
      <button
        type="button"
        className="year-select__value"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Année ${year}, choisir une autre année`}
        onClick={() => setOpen((o) => !o)}
      >
        {year}
        <Icon name="expand" />
      </button>
      <button
        type="button"
        className="year-select__arrow"
        aria-label={next === undefined ? 'Pas d’année suivante' : `Année ${next}`}
        disabled={next === undefined}
        onClick={() => next !== undefined && goYear(next)}
      >
        <Icon name="next" />
      </button>
      {open && (
        <div
          ref={listRef}
          className="year-select__menu"
          role="listbox"
          aria-label="Années disponibles"
          onKeyDown={(e) => moveFocus(e, false)}
        >
          {[...years].reverse().map((y) => (
            <button
              key={y}
              type="button"
              role="option"
              aria-selected={y === year}
              className="year-select__option"
              onClick={() => {
                goYear(y);
                setOpen(false);
              }}
            >
              {y}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Slider des mois de l'année affichée : le curseur saute d'un mois à l'autre (jour et heure
 * conservés). Les parties de l'année sans données sont hachurées.
 */
function MonthSlider({ value, periods, onPick }: PartProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  /** Position du curseur pendant un glisser (en %), `null` au repos. */
  const [dragPct, setDragPct] = useState<number | null>(null);
  const { year, month } = partsOf(value);
  const span = yearSpan(year);
  const len = span.end - span.start;
  const pct = (ms: number) => clamp((ms - span.start) / len, 0, 1) * 100;

  /**
   * Le curseur suit le pointeur sans délai ; le mois change dès qu'on franchit une
   * graduation, et le curseur se recale au milieu du mois au relâcher.
   */
  const follow = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    setDragPct(ratio * 100);
    const m = partsOf(span.start + Math.min(ratio, 0.99999) * len).month;
    if (m !== month) onPick(withParts(value, { month: m }));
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
  const dragging = dragPct !== null;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = {
      ArrowLeft: month - 1,
      ArrowDown: month - 1,
      ArrowRight: month + 1,
      ArrowUp: month + 1,
      Home: 0,
      End: 11,
    }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    onPick(withParts(value, { month: clamp(target, 0, 11) }));
  };

  const months = MONTH_LABELS.map((label, m) => ({
    m,
    label,
    left: pct(Date.UTC(year, m, 1)),
    right: pct(Date.UTC(year, m + 1, 1)),
    enabled: covered(withParts(value, { month: m }), periods),
  }));
  const current = months[month];
  const thumbLeft = current ? (current.left + current.right) / 2 : 0;
  const coveredParts = periods
    .map((p) => ({ start: Math.max(p.start, span.start), end: Math.min(p.end, span.end) }))
    .filter((p) => p.end > p.start);

  return (
    <div className={`month-slider${dragging ? ' month-slider--dragging' : ''}`}>
      <div
        ref={trackRef}
        className="month-slider__track"
        role="slider"
        tabIndex={0}
        aria-label="Mois"
        aria-valuemin={1}
        aria-valuemax={12}
        aria-valuenow={month + 1}
        aria-valuetext={formatShortDate(value)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        <div className="month-slider__rail">
          {coveredParts.map((p) => (
            <div
              key={p.start}
              className="month-slider__covered"
              style={{ left: `${pct(p.start)}%`, width: `${pct(p.end) - pct(p.start)}%` }}
            />
          ))}
        </div>
        {months.slice(1).map((mo) => (
          <span key={mo.m} className="month-slider__tick" style={{ left: `${mo.left}%` }} />
        ))}
        <div className="month-slider__thumb" style={{ left: `${dragPct ?? thumbLeft}%` }} />
      </div>
      <div className="month-slider__labels">
        {months.map((mo) => (
          <button
            key={mo.m}
            type="button"
            tabIndex={-1}
            className="month-slider__label"
            aria-pressed={mo.m === month}
            disabled={!mo.enabled}
            style={{ left: `${mo.left}%`, width: `${mo.right - mo.left}%` }}
            onClick={() => onPick(withParts(value, { month: mo.m }))}
          >
            {mo.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Bouton « Jour » : déroule vers la gauche tous les jours du mois. */
function DayMenu({ value, periods, onPick }: PartProps) {
  const { open, setOpen, ref } = useMenu();
  const listRef = useRef<HTMLDivElement>(null);
  const { year, month, day } = partsOf(value);
  // Consignation (travaux planifiés ou saisis) : en rouge ; ligne indisponible sans consignation :
  // en orange.
  const marques = useJoursConsignes().data;

  useLayoutEffect(() => {
    if (open) listRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }, [open]);

  return (
    <div className="day-menu" ref={ref}>
      {open && (
        <div
          ref={listRef}
          className="day-menu__panel"
          role="group"
          aria-label={`Jours de ${MONTH_LABELS[month]} ${year}`}
          onKeyDown={(e) => moveFocus(e, true)}
        >
          {Array.from({ length: daysInMonth(year, month) }, (_, i) => {
            const ms = withParts(value, { day: i + 1 });
            const weekday = new Date(ms).getUTCDay();
            const iso = new Date(ms).toISOString().slice(0, 10);
            const consigne = marques?.consignes.has(iso) ?? false;
            const indispo = !consigne && (marques?.indisponibles.has(iso) ?? false);
            return (
              <button
                key={i}
                type="button"
                className={`chip${weekday === 0 || weekday === 6 ? ' chip--weekend' : ''}${consigne ? ' chip--consigne' : ''}${indispo ? ' chip--indispo' : ''}`}
                aria-pressed={i + 1 === day}
                aria-label={`${formatShortDate(ms)}${consigne ? ', consignation' : indispo ? ', ligne indisponible' : ''}`}
                title={
                  consigne
                    ? 'Au moins une ligne consignée ce jour-là'
                    : indispo
                      ? 'Au moins une ligne indisponible ce jour-là (sans consignation)'
                      : undefined
                }
                disabled={!covered(ms, periods)}
                onClick={() => {
                  onPick(ms);
                  setOpen(false);
                }}
              >
                <small className="chip__hint">{weekdayInitial(ms)}</small>
                {i + 1}
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        className="day-menu__button"
        aria-expanded={open}
        aria-label={`Jour : ${formatShortDate(value)}, choisir un autre jour`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="day-menu__caption">Jour</span>
        <span className="day-menu__value">
          {weekdayFmt.format(value).replace('.', '')} {day}
        </span>
      </button>
    </div>
  );
}
