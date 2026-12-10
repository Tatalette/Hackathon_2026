import { describe, expect, it } from 'vitest';
import type { TimelineRange } from '../types/api';
import {
  DAY_MS,
  HOUR_MS,
  buildTicks,
  equivalentIn,
  followWindow,
  formatHour,
  fromInputValue,
  parseIso,
  serieOf,
  toInputValue,
  toIso,
  toSpan,
  windowAround,
  withParts,
  daysInMonth,
  MONTH_LABELS,
  weekdayInitial,
  clampToPeriods,
  yearsOf,
  moveMark,
  presentIn,
} from './time';

const RANGE: TimelineRange = {
  histo: { debut: '2025-01-01T00:00:00', fin: '2025-12-31T23:00:00', pas: 'PT1H' },
  prev: { debut: '2027-01-01T00:00:00', fin: '2027-12-31T23:00:00', pas: 'PT1H' },
};
const HISTO = toSpan(RANGE.histo);
const PREV = toSpan(RANGE.prev);

describe('parseIso / toIso', () => {
  it('lit une date naïve comme UTC, quel que soit le fuseau du navigateur', () => {
    expect(parseIso('2025-03-14T10:00:00')).toBe(Date.UTC(2025, 2, 14, 10));
  });

  it("fait l'aller-retour et arrondit à l'heure inférieure", () => {
    expect(toIso(Date.UTC(2025, 2, 14, 10, 59))).toBe('2025-03-14T10:00:00');
    expect(toIso(parseIso('2027-12-31T23:00:00'))).toBe('2027-12-31T23:00:00');
  });

  it("formate l'heure sur deux chiffres", () => {
    expect(formatHour(parseIso('2025-03-14T07:00:00'))).toBe('07:00');
  });
});

describe('serieOf / equivalentIn', () => {
  it('déduit la série de la date, bornes incluses', () => {
    expect(serieOf(HISTO.start, RANGE)).toBe('histo');
    expect(serieOf(HISTO.end, RANGE)).toBe('histo');
    expect(serieOf(parseIso('2027-06-01T12:00:00'), RANGE)).toBe('prev');
  });

  it('renvoie null en dehors des deux périodes (pas de données en 2026)', () => {
    expect(serieOf(parseIso('2026-06-01T00:00:00'), RANGE)).toBeNull();
  });

  it("conserve le jour et l'heure en changeant de série", () => {
    const ms = parseIso('2025-03-14T10:00:00');
    expect(toIso(equivalentIn(ms, HISTO, PREV))).toBe('2027-03-14T10:00:00');
  });
});

describe('windowAround', () => {
  it('couvre toute la période au zoom « année »', () => {
    expect(windowAround(parseIso('2025-06-01T00:00:00'), 'annee', HISTO)).toEqual(HISTO);
  });

  it('centre une semaine sur la date', () => {
    const ms = parseIso('2025-06-15T12:00:00');
    const win = windowAround(ms, 'semaine', HISTO);
    expect(win.end - win.start).toBe(7 * DAY_MS);
    expect(ms - win.start).toBe(3.5 * DAY_MS);
  });

  it('ne déborde pas des bornes de la période', () => {
    const win = windowAround(HISTO.start + HOUR_MS, 'mois', HISTO);
    expect(win.start).toBe(HISTO.start);
    const end = windowAround(HISTO.end, 'mois', HISTO);
    expect(end.end).toBe(HISTO.end);
  });
});

describe('followWindow', () => {
  const ms = parseIso('2025-06-15T12:00:00');
  const win = windowAround(ms, 'semaine', HISTO);

  it('ne bouge pas tant que la date reste loin des bords', () => {
    expect(followWindow(win, ms + DAY_MS, 'semaine', HISTO, 0.15)).toBe(win);
  });

  it("glisse d'une heure quand la date avance d'une heure près du bord (pas de saut)", () => {
    const edge = win.end - 0.15 * (win.end - win.start);
    const next = followWindow(win, edge + HOUR_MS, 'semaine', HISTO, 0.15);
    expect(next.start - win.start).toBe(HOUR_MS);
  });

  it('se recentre si le zoom change', () => {
    expect(followWindow(win, ms, 'mois', HISTO, 0.15)).toEqual(windowAround(ms, 'mois', HISTO));
  });

  it('reste dans la période', () => {
    const next = followWindow(win, HISTO.end, 'semaine', HISTO, 0.15);
    expect(next.end).toBe(HISTO.end);
  });
});

describe('buildTicks', () => {
  it('place un repère libellé par mois au zoom « année »', () => {
    const majors = buildTicks(HISTO, 'annee').filter((t) => t.level === 'major');
    expect(majors).toHaveLength(12);
    expect(majors[0]?.label).toMatch(/janv.*2025/);
  });

  it('place un repère libellé par jour et un petit trait par heure au zoom « semaine »', () => {
    const start = parseIso('2025-06-02T00:00:00');
    const ticks = buildTicks({ start, end: start + 7 * DAY_MS }, 'semaine');
    expect(ticks.filter((t) => t.level === 'major')).toHaveLength(8);
    expect(ticks).toHaveLength(7 * 24 + 1);
  });

  it('renvoie des graduations triées et dans la fenêtre', () => {
    const win = windowAround(parseIso('2025-03-20T00:00:00'), 'mois', HISTO);
    const ticks = buildTicks(win, 'mois');
    expect(ticks.every((t) => t.ms >= win.start && t.ms <= win.end)).toBe(true);
    expect(ticks.map((t) => t.ms)).toEqual([...ticks.map((t) => t.ms)].sort((a, b) => a - b));
  });
});

describe('saisie datetime-local', () => {
  it("fait l'aller-retour avec la valeur du champ", () => {
    const ms = parseIso('2025-03-14T10:00:00');
    expect(toInputValue(ms)).toBe('2025-03-14T10:00');
    expect(fromInputValue('2025-03-14T10:00')).toBe(ms);
  });

  it("arrondit les minutes à l'heure et refuse une saisie incomplète", () => {
    expect(fromInputValue('2025-03-14T10:45')).toBe(parseIso('2025-03-14T10:00:00'));
    expect(fromInputValue('')).toBeNull();
    expect(fromInputValue('2025-03-14')).toBeNull();
  });
});

describe('sélecteur mois / jour / heure', () => {
  it('change le mois en gardant jour et heure, ramené au dernier jour si besoin', () => {
    const ms = parseIso('2025-01-31T14:00:00');
    expect(toIso(withParts(ms, { month: 1 }))).toBe('2025-02-28T14:00:00');
    expect(toIso(withParts(ms, { month: 2 }))).toBe('2025-03-31T14:00:00');
  });

  it("change le jour ou l'heure seuls", () => {
    const ms = parseIso('2025-06-15T08:00:00');
    expect(toIso(withParts(ms, { day: 3 }))).toBe('2025-06-03T08:00:00');
    expect(toIso(withParts(ms, { hour: 23 }))).toBe('2025-06-15T23:00:00');
  });

  it('connaît la longueur des mois et les libellés', () => {
    expect(daysInMonth(2025, 1)).toBe(28);
    expect(daysInMonth(2028, 1)).toBe(29);
    expect(MONTH_LABELS).toHaveLength(12);
    expect(MONTH_LABELS[0]).toBe('janv');
    expect(weekdayInitial(parseIso('2025-06-02T00:00:00'))).toBe('L');
  });
});

describe('sélecteur année / mois / jour', () => {
  const periods = [
    { start: parseIso('2025-01-01T00:00:00'), end: parseIso('2025-12-31T23:00:00') },
    { start: parseIso('2027-03-01T00:00:00'), end: parseIso('2028-02-29T23:00:00') },
  ];

  it('liste les années couvertes, sans les trous', () => {
    expect(yearsOf(periods)).toEqual([2025, 2027, 2028]);
  });

  it('ramène une date hors période dans la période la plus proche', () => {
    const inside = parseIso('2025-06-10T08:00:00');
    expect(clampToPeriods(inside, periods)).toBe(inside);
    expect(toIso(clampToPeriods(parseIso('2027-01-15T08:00:00'), periods))).toBe(
      '2027-03-01T00:00:00',
    );
    expect(toIso(clampToPeriods(parseIso('2026-01-02T00:00:00'), periods))).toBe(
      '2025-12-31T23:00:00',
    );
  });
});

describe('timelapse : entrée et sortie', () => {
  const period = { start: parseIso('2025-01-01T00:00:00'), end: parseIso('2025-12-31T23:00:00') };
  const marks = { start: parseIso('2025-03-01T00:00:00'), end: parseIso('2025-04-01T00:00:00') };

  it("déplace l'entrée sans dépasser la sortie (un jour d'écart minimum)", () => {
    expect(toIso(moveMark(marks, 'start', parseIso('2025-05-10T00:00:00'), period).start)).toBe(
      '2025-03-31T00:00:00',
    );
    expect(moveMark(marks, 'start', parseIso('2024-06-01T00:00:00'), period).start).toBe(
      period.start,
    );
  });

  it("déplace la sortie sans passer avant l'entrée ni après la période", () => {
    expect(toIso(moveMark(marks, 'end', parseIso('2025-01-15T00:00:00'), period).end)).toBe(
      '2025-03-02T00:00:00',
    );
    expect(moveMark(marks, 'end', parseIso('2026-06-01T00:00:00'), period).end).toBe(period.end);
  });
});

describe("bouton « Aujourd'hui »", () => {
  const histo = { start: parseIso('2025-01-01T00:00:00'), end: parseIso('2025-12-31T23:00:00') };
  const prev = { start: parseIso('2027-01-01T00:00:00'), end: parseIso('2027-12-31T23:00:00') };

  it('garde la date réelle (à l’heure près) quand elle est couverte', () => {
    expect(toIso(presentIn(parseIso('2025-06-10T14:35:00'), [histo, prev]))).toBe(
      '2025-06-10T14:00:00',
    );
  });

  it("sinon prend le même jour dans l'année la plus proche, l'historique à égalité", () => {
    expect(toIso(presentIn(parseIso('2026-12-10T09:20:00'), [histo, prev]))).toBe(
      '2025-12-10T09:00:00',
    );
    expect(toIso(presentIn(parseIso('2028-03-05T09:00:00'), [histo, prev]))).toBe(
      '2027-03-05T09:00:00',
    );
  });
});
