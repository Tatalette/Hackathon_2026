/**
 * Dates-heures de la timeline.
 *
 * Le backend envoie des dates « naïves » sans fuseau (`2025-03-14T10:00:00`, hypothèse H7).
 * On les manipule en millisecondes en les lisant comme de l'UTC, et on les affiche en UTC :
 * l'heure affichée est donc exactement celle des données, quel que soit le fuseau du navigateur.
 */
import type { IsoDateTime, SourceSerie, TimelineRange, TimelineSpan } from '../types/api';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

/** `2025-03-14T10:00:00` → millisecondes (lu comme UTC). `NaN` si la chaîne est illisible. */
export function parseIso(value: IsoDateTime): number {
  return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}

/** Millisecondes → `2025-03-14T10:00:00`, arrondi à l'heure inférieure. */
export function toIso(ms: number): IsoDateTime {
  return new Date(floorHour(ms)).toISOString().slice(0, 19);
}

export function floorHour(ms: number): number {
  return Math.floor(ms / HOUR_MS) * HOUR_MS;
}

export function roundHour(ms: number): number {
  return Math.round(ms / HOUR_MS) * HOUR_MS;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/* ------------------------------------------------------------------ */
/* Périodes historique / prévision                                     */
/* ------------------------------------------------------------------ */

export interface Span {
  start: number;
  end: number;
}

export function toSpan(span: TimelineSpan): Span {
  return { start: parseIso(span.debut), end: parseIso(span.fin) };
}

/** Série contenant cette date, ou `null` si elle tombe hors des deux périodes (ex. 2026). */
export function serieOf(ms: number, range: TimelineRange): SourceSerie | null {
  for (const serie of ['histo', 'prev'] as const) {
    const { start, end } = toSpan(range[serie]);
    if (ms >= start && ms <= end) return serie;
  }
  return null;
}

/**
 * Même position relative dans l'autre série : le 14 mars 10 h de l'historique devient
 * le 14 mars 10 h de la prévision (à la longueur d'année près).
 */
export function equivalentIn(ms: number, from: Span, to: Span): number {
  return clamp(to.start + (ms - from.start), to.start, to.end);
}

/* ------------------------------------------------------------------ */
/* Fenêtre visible et graduations de la règle                          */
/* ------------------------------------------------------------------ */

export type TimelineZoom = 'annee' | 'mois' | 'semaine';

export const ZOOM_LABELS: Record<TimelineZoom, string> = {
  annee: 'Année',
  mois: 'Mois',
  semaine: 'Semaine',
};

/** Durée affichée par la règle pour chaque niveau de zoom (`null` : toute la période). */
const ZOOM_SPAN_MS: Record<TimelineZoom, number | null> = {
  annee: null,
  mois: 31 * DAY_MS,
  semaine: WEEK_MS,
};

/** Pas d'avance de la lecture automatique, adapté au zoom pour garder un rythme lisible. */
export const PLAY_STEP_MS: Record<TimelineZoom, number> = {
  annee: DAY_MS,
  mois: 6 * HOUR_MS,
  semaine: HOUR_MS,
};

/** Fenêtre de la règle centrée sur `center`, sans déborder de la période. */
export function windowAround(center: number, zoom: TimelineZoom, period: Span): Span {
  const width = ZOOM_SPAN_MS[zoom];
  if (width === null || width >= period.end - period.start) return { ...period };
  const start = clamp(floorHour(center - width / 2), period.start, period.end - width);
  return { start, end: start + width };
}

/**
 * Fenêtre qui suit la date en glissant, sans saut : tant que la date reste à plus de
 * `marginRatio` (fraction de la largeur) des bords, la fenêtre ne bouge pas ; sinon elle se
 * décale juste assez pour garder la date à cette distance du bord.
 * Renvoie `prev` lui-même s'il n'y a rien à changer (comparaison par référence possible).
 * Sans fenêtre précédente compatible (autre zoom, autre période), la date est centrée.
 */
export function followWindow(
  prev: Span | null,
  ms: number,
  zoom: TimelineZoom,
  period: Span,
  marginRatio: number,
): Span {
  const centered = windowAround(ms, zoom, period);
  const width = centered.end - centered.start;
  if (
    prev === null ||
    prev.end - prev.start !== width ||
    prev.start < period.start ||
    prev.end > period.end
  ) {
    return centered;
  }
  const margin = width * marginRatio;
  let start = prev.start;
  if (ms < start + margin) start = ms - margin;
  else if (ms > start + width - margin) start = ms + margin - width;
  start = clamp(start, period.start, period.end - width);
  return start === prev.start ? prev : { start, end: start + width };
}

/** Décale la fenêtre de `deltaMs` sans sortir de la période. */
export function panWindow(win: Span, deltaMs: number, period: Span): Span {
  const width = win.end - win.start;
  const start = clamp(win.start + deltaMs, period.start, period.end - width);
  return { start, end: start + width };
}

export interface Tick {
  ms: number;
  /** `major` : trait long + libellé ; `medium` : trait moyen ; `minor` : petit trait. */
  level: 'major' | 'medium' | 'minor';
  label?: string;
}

const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' });
const dayFmt = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function startOfUtcDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** Graduations d'une fenêtre, comme sur une règle : plus on zoome, plus elles sont fines. */
export function buildTicks(win: Span, zoom: TimelineZoom): Tick[] {
  const ticks: Tick[] = [];
  const inWindow = (ms: number) => ms >= win.start && ms <= win.end;

  if (zoom === 'annee') {
    // Mois en graduations principales, semaines (lundis) en petites graduations.
    const first = new Date(win.start);
    let y = first.getUTCFullYear();
    let m = first.getUTCMonth();
    for (;;) {
      const ms = Date.UTC(y, m, 1);
      if (ms > win.end) break;
      if (inWindow(ms)) {
        const label = m === 0 ? `${monthFmt.format(ms)} ${y}` : monthFmt.format(ms);
        ticks.push({ ms, level: 'major', label });
      }
      m += 1;
      if (m === 12) {
        m = 0;
        y += 1;
      }
    }
    for (let ms = startOfUtcDay(win.start); ms <= win.end; ms += DAY_MS) {
      const d = new Date(ms);
      if (d.getUTCDay() === 1 && d.getUTCDate() !== 1 && inWindow(ms)) {
        ticks.push({ ms, level: d.getUTCDate() === 15 ? 'medium' : 'minor' });
      } else if (d.getUTCDate() === 15 && inWindow(ms)) {
        ticks.push({ ms, level: 'medium' });
      }
    }
  } else {
    // Jours en graduations principales ; heures (semaine) ou quarts de journée (mois) en dessous.
    const minorStep = zoom === 'semaine' ? HOUR_MS : 6 * HOUR_MS;
    for (let ms = startOfUtcDay(win.start); ms <= win.end; ms += minorStep) {
      if (!inWindow(ms)) continue;
      const d = new Date(ms);
      const hour = d.getUTCHours();
      if (hour === 0) {
        // Au zoom « mois », un libellé par jour laisse ~40 px : le nom du mois n'apparaît que
        // le 1er (la période affichée est rappelée au-dessus de la règle).
        const label =
          zoom === 'semaine'
            ? dayFmt.format(ms)
            : d.getUTCDate() === 1
              ? `1 ${monthFmt.format(ms)}`
              : String(d.getUTCDate());
        ticks.push({ ms, level: 'major', label });
      } else {
        ticks.push({ ms, level: hour % 6 === 0 && zoom === 'semaine' ? 'medium' : 'minor' });
      }
    }
  }
  return ticks.sort((a, b) => a.ms - b.ms);
}

/* ------------------------------------------------------------------ */
/* Affichage et saisie                                                 */
/* ------------------------------------------------------------------ */

const longDateFmt = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortDateFmt = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** `vendredi 14 mars 2025` */
export function formatLongDate(ms: number): string {
  return longDateFmt.format(ms);
}

/** `14 mars 2025` */
export function formatShortDate(ms: number): string {
  return shortDateFmt.format(ms);
}

/** `10:00` */
export function formatHour(ms: number): string {
  return `${String(new Date(ms).getUTCHours()).padStart(2, '0')}:00`;
}

/** Valeur d'un `<input type="datetime-local">` : `2025-03-14T10:00`. */
export function toInputValue(ms: number): string {
  return toIso(ms).slice(0, 16);
}

/** Lecture d'un `<input type="datetime-local">`, arrondie à l'heure. `null` si vide ou invalide. */
export function fromInputValue(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const ms = parseIso(`${value.slice(0, 16)}:00`);
  return Number.isNaN(ms) ? null : floorHour(ms);
}

/* ------------------------------------------------------------------ */
/* Sélecteur de date (mois / jour / heure)                             */
/* ------------------------------------------------------------------ */

/** Libellés courts des mois, de janvier à décembre. */
export const MONTH_LABELS = Array.from({ length: 12 }, (_, m) =>
  monthFmt.format(Date.UTC(2025, m, 1)).replace('.', ''),
);

/** Initiale du jour de la semaine (L, M, M, J, V, S, D). */
const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'narrow', timeZone: 'UTC' });
export function weekdayInitial(ms: number): string {
  return weekdayFmt.format(ms).toUpperCase();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export interface DateParts {
  year: number;
  /** 0 = janvier */
  month: number;
  day: number;
  hour: number;
}

export function partsOf(ms: number): DateParts {
  const d = new Date(ms);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
  };
}

/**
 * Remplace une partie de la date en gardant les autres : passer du 31 janvier à février
 * donne le 28 (ou 29) février, à la même heure.
 */
export function withParts(ms: number, change: Partial<DateParts>): number {
  const p = { ...partsOf(ms), ...change };
  const day = Math.min(p.day, daysInMonth(p.year, p.month));
  return Date.UTC(p.year, p.month, day, p.hour);
}

/** Ramène une date dans la période couverte la plus proche (inchangée si déjà couverte). */
export function clampToPeriods(ms: number, periods: readonly Span[]): number {
  let best = ms;
  let bestGap = Infinity;
  for (const p of periods) {
    const c = clamp(ms, p.start, p.end);
    const gap = Math.abs(c - ms);
    if (gap < bestGap) {
      best = c;
      bestGap = gap;
    }
  }
  return best;
}

/** Années touchées par au moins une période, triées. */
export function yearsOf(periods: readonly Span[]): number[] {
  const years = new Set<number>();
  for (const p of periods) {
    for (let y = partsOf(p.start).year; y <= partsOf(p.end).year; y++) years.add(y);
  }
  return [...years].sort((a, b) => a - b);
}

/** Début (inclus) et fin (exclue) d'une année civile UTC. */
export function yearSpan(year: number): Span {
  return { start: Date.UTC(year, 0, 1), end: Date.UTC(year + 1, 0, 1) };
}

/** Point d'entrée ou de sortie d'un timelapse. */
export type Mark = 'start' | 'end';

/** Place un point d'entrée ou de sortie dans la période, en gardant au moins un jour d'écart. */
export function moveMark(marks: Span, which: Mark, ms: number, period: Span): Span {
  if (which === 'start') {
    return { ...marks, start: clamp(ms, period.start, Math.max(period.start, marks.end - DAY_MS)) };
  }
  return { ...marks, end: clamp(ms, Math.min(period.end, marks.start + DAY_MS), period.end) };
}

/**
 * « Aujourd'hui » dans les données : la date réelle (à l'heure près) si une période la couvre,
 * sinon le même jour à la même heure dans l'année couverte la plus proche — la première
 * période listée (l'historique) l'emporte à égalité.
 */
export function presentIn(now: number, periods: readonly Span[]): number {
  const hour = floorHour(now);
  if (periods.some((p) => hour >= p.start && hour <= p.end)) return hour;
  const year = partsOf(hour).year;
  let best: number | null = null;
  let bestGap = Infinity;
  for (const y of yearsOf(periods)) {
    const candidate = withParts(hour, { year: y });
    const gap = Math.abs(y - year);
    if (gap < bestGap && periods.some((p) => candidate >= p.start && candidate <= p.end)) {
      best = candidate;
      bestGap = gap;
    }
  }
  return best ?? clampToPeriods(hour, periods);
}
