import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '../../api/errors';
import { useUiStore } from '../../store/uiStore';
import { parseLigneId } from '../../utils/network';
import { type StationNames, ligneLabel } from '../../utils/placeNames';
import type { NetworkState, TimelineRange, UiConfig } from '../../types/api';
import {
  DAY_MS,
  HOUR_MS,
  type Span,
  clamp,
  presentIn,
  formatHour,
  formatShortDate,
  parseIso,
  serieOf,
  toIso,
  toSpan,
} from '../../utils/time';
import { DatePicker } from './DatePicker';
import { Icon } from './icons';
import { HourSlider } from './HourSlider';
import { corseNight } from '../../utils/sun';
import { useMenu } from './useMenu';

interface TimelineProps {
  range: TimelineRange;
  config: UiConfig;
  names: StationNames;
  /** État affiché sur la carte (peut être celui de la date précédente pendant un chargement). */
  state: NetworkState | undefined;
  fetching: boolean;
  error: unknown;
}

const yearOf = (ms: number) => new Date(ms).getUTCFullYear();

/** Pas de la lecture et des boutons Précédent / Suivant. */
type PlayStep = 'heure' | 'jour';
/** `intervalMs` : cadence de la lecture en x1, 1,5 s entre deux pas pour suivre les changements. */
const PLAY_STEPS: Record<PlayStep, { ms: number; intervalMs: number; label: string }> = {
  heure: { ms: HOUR_MS, intervalMs: 1500, label: 'Heure par heure' },
  jour: { ms: DAY_MS, intervalMs: 1500, label: 'Jour par jour' },
};

/** Vitesses de lecture : l'intervalle entre deux pas est divisé d'autant. */
const VITESSES = [1, 2, 3] as const;
type Vitesse = (typeof VITESSES)[number];
const vitesseSuivante = (v: Vitesse): Vitesse =>
  VITESSES[(VITESSES.indexOf(v) + 1) % VITESSES.length] ?? 1;

const nightAt = (ms: number) => corseNight(ms).night;

const numericDate = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});
const weekdayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' });
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const sameDay = (a: number, b: number) => Math.floor(a / DAY_MS) === Math.floor(b / DAY_MS);

/**
 * Timeline posée sur le bas de la carte (sans fenêtre), en une barre : Précédent, Lecture, bouton de date
 * (sélecteur année / mois / jour et « Aujourd'hui »), règle des 24 heures du jour, Suivant.
 * Le pas (heure par heure ou jour par jour) règle la lecture et les boutons Précédent / Suivant.
 * La date choisie est stockée dans le store ; la carte se met à jour via `GET /network/state`.
 */
export function Timeline({ range, config, state, fetching, error, names }: TimelineProps) {
  const datetime = useUiStore((s) => s.datetime);
  const setDatetime = useUiStore((s) => s.setDatetime);
  const [playing, setPlaying] = useState(false);
  /** Heure de référence du bouton « Aujourd'hui », relue à chaque clic. */
  const [today, setToday] = useState(() => Date.now());
  const [playStep, setPlayStep] = useState<PlayStep>('heure');
  const [vitesse, setVitesse] = useState<Vitesse>(1);
  const rootRef = useRef<HTMLElement>(null);
  const dayNight = useUiStore((s) => s.dayNight);
  const setDayNight = useUiStore((s) => s.setDayNight);

  // Hauteur occupée en bas de la carte : les contrôles MapLibre du bas remontent d'autant.
  useLayoutEffect(() => {
    const el = rootRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const observer = new ResizeObserver(() =>
      parent.style.setProperty('--timeline-h', `${el.offsetHeight}px`),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const ms = parseIso(datetime ?? range.histo.debut);
  // La série (historique / prévision) découle de la date choisie.
  const serie = serieOf(ms, range) ?? 'histo';
  const spans = useMemo(() => ({ histo: toSpan(range.histo), prev: toSpan(range.prev) }), [range]);
  const period = spans[serie];
  const periods = useMemo(() => [spans.histo, spans.prev], [spans]);

  const go = (next: number) => {
    setDatetime(toIso(clamp(next, period.start, period.end)));
  };
  const step = (delta: number) => {
    setPlaying(false);
    go(ms + delta);
  };

  // Lecture automatique, arrêtée en fin de période.
  const stepMs = PLAY_STEPS[playStep].ms;
  const intervalMs = PLAY_STEPS[playStep].intervalMs / vitesse;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const current = useUiStore.getState().datetime;
      if (!current) return;
      const next = parseIso(current) + stepMs;
      if (next >= period.end) {
        useUiStore.getState().setDatetime(toIso(period.end));
        setPlaying(false);
      } else {
        useUiStore.getState().setDatetime(toIso(next));
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, stepMs, intervalMs, period.end]);

  const togglePlay = () => {
    if (!playing && ms >= period.end) go(period.start);
    setPlaying((p) => !p);
  };

  /** Saut vers une date choisie, éventuellement dans l'autre série. */
  const jump = (t: number) => {
    setPlaying(false);
    setDatetime(toIso(t));
  };

  // Aujourd'hui : la vraie date si elle a des données, sinon le même jour dans l'année
  // couverte la plus proche (l'historique, pour une analyse N-1).
  const present = presentIn(today, periods);
  const presentIsReal = present === Math.floor(today / HOUR_MS) * HOUR_MS;
  const goToday = () => {
    const latest = presentIn(Date.now(), periods);
    setToday(Date.now());
    jump(latest);
  };
  const todayHint = presentIsReal
    ? `Aujourd'hui : ${formatShortDate(present)}, ${formatHour(present)}`
    : `Pas de données pour aujourd'hui : même jour et même heure en ${yearOf(present)}`;
  const dateLabel = `${sameDay(ms, present) ? "Aujourd'hui" : capitalize(weekdayLong.format(ms))}, ${numericDate.format(ms)}`;

  const horsService = state?.lignes.filter((l) => l.etat !== 'disponible') ?? [];
  const stale = fetching || (state !== undefined && state.datetime !== datetime);

  return (
    <section
      ref={rootRef}
      className="timeline"
      data-serie={serie}
      // Lecture heure par heure : le curseur glisse d'une heure à l'autre en continu.
      data-lecture={playing ? playStep : undefined}
      style={{ '--lecture-ms': `${intervalMs}ms` } as CSSProperties}
      aria-label="Timeline"
    >
      <div className="timeline__top">
        <StatusChip
          count={horsService.length}
          ids={horsService.map((l) => {
            const { posteA, posteB, circuit } = parseLigneId(l.id);
            const nom = ligneLabel(posteA, posteB, names) + (circuit ? ` (${circuit})` : '');
            return `${nom} — ${config.states[l.etat].label}`;
          })}
          loading={stale}
          hasState={state !== undefined}
        />
        {serie === 'prev' && <span className="timeline__badge">Prévision</span>}
        <div className="timeline__spacer" />
        <div className="timeline__reglages">
          <button
            type="button"
            className="timeline__daynight"
            aria-pressed={dayNight}
            title={
              dayNight
                ? 'Cycle jour / nuit activé : la carte s’assombrit après le coucher du soleil'
                : 'Activer le cycle jour / nuit'
            }
            onClick={() => setDayNight(!dayNight)}
          >
            <Icon name="moon" />
            Jour / nuit
          </button>
          <div className="segmented segmented--small" role="radiogroup" aria-label="Pas">
            {(Object.keys(PLAY_STEPS) as PlayStep[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={playStep === k}
                className="segmented__item"
                onClick={() => setPlayStep(k)}
              >
                {PLAY_STEPS[k].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="timeline__bar">
        <BarButton
          icon="prevDay"
          caption="Précédent"
          label={playStep === 'heure' ? 'Heure précédente' : 'Jour précédent'}
          disabled={ms <= period.start}
          onClick={() => step(-stepMs)}
        />
        <BarButton
          icon={playing ? 'pause' : 'play'}
          caption={playing ? 'Pause' : 'Lecture'}
          label={playing ? 'Arrêter la lecture' : 'Lancer la lecture'}
          onClick={togglePlay}
        />
        <DateButton
          label={dateLabel}
          value={ms}
          periods={periods}
          todayHint={todayHint}
          onChange={jump}
          onToday={goToday}
        />
        <HourSlider
          value={ms}
          period={period}
          onChange={jump}
          onTogglePlay={togglePlay}
          nightAt={dayNight ? nightAt : undefined}
        />
        <BarButton
          icon="nextDay"
          caption="Suivant"
          label={playStep === 'heure' ? 'Heure suivante' : 'Jour suivant'}
          disabled={ms >= period.end}
          onClick={() => step(stepMs)}
          colle
        />
        <div className="bar-button">
          <button
            type="button"
            className="bar-button__round bar-button__round--vitesse"
            aria-label={`Vitesse de lecture x${vitesse} : passer à x${vitesseSuivante(vitesse)}`}
            title={`Vitesse de lecture x${vitesse} (cliquer pour x${vitesseSuivante(vitesse)})`}
            onClick={() => setVitesse(vitesseSuivante)}
          >
            x{vitesse}
          </button>
          <span className="bar-button__caption" aria-hidden="true">
            Vitesse
          </span>
        </div>
      </div>

      {error !== null && error !== undefined && (
        <p className="timeline__message timeline__message--error" role="alert">
          État du réseau indisponible : {errorMessage(error)}
        </p>
      )}
    </section>
  );
}

interface StatusChipProps {
  count: number;
  ids: string[];
  loading: boolean;
  hasState: boolean;
}

/** Résumé de l'état affiché : nombre de lignes hors service (détail au survol). */
function StatusChip({ count, ids, loading, hasState }: StatusChipProps) {
  if (!hasState) {
    return <span className="status-chip status-chip--loading">Chargement…</span>;
  }
  const text =
    count === 0
      ? 'Toutes les lignes en service'
      : `${count} ligne${count > 1 ? 's' : ''} hors service`;
  return (
    <span
      className={`status-chip${count > 0 ? ' status-chip--warn' : ''}${loading ? ' status-chip--loading' : ''}`}
      title={ids.join('\n') || undefined}
    >
      <span className="status-chip__dot" />
      {text}
    </span>
  );
}

interface BarButtonProps {
  icon: 'prevDay' | 'nextDay' | 'play' | 'pause';
  caption: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Collé à l'élément de gauche (Suivant, juste après la règle des heures). */
  colle?: boolean;
}

/** Bouton rond de la barre, avec sa légende dessous. */
function BarButton({ icon, caption, label, onClick, disabled, colle }: BarButtonProps) {
  return (
    <div className={`bar-button${colle ? ' bar-button--colle' : ''}`}>
      <button
        type="button"
        className={`bar-button__round${icon === 'play' || icon === 'pause' ? ' bar-button__round--play' : ''}`}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon name={icon} />
      </button>
      <span className="bar-button__caption" aria-hidden="true">
        {caption}
      </span>
    </div>
  );
}

interface DateButtonProps {
  label: string;
  value: number;
  periods: readonly Span[];
  todayHint: string;
  onChange: (ms: number) => void;
  onToday: () => void;
}

/** « Aujourd'hui, 10/12/2025 ⌄ » : ouvre vers le haut le sélecteur année / mois / jour. */
function DateButton({ label, value, periods, todayHint, onChange, onToday }: DateButtonProps) {
  const { open, setOpen, ref } = useMenu();
  return (
    <div className="date-button" ref={ref}>
      <button
        type="button"
        className="date-button__pill"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        <Icon name="expand" />
      </button>
      <span className="bar-button__caption" aria-hidden="true">
        Changer la date
      </span>
      {open && (
        <div className="date-button__popover" role="dialog" aria-label="Choisir une date">
          <div className="date-button__head">
            <span>Choisir une date</span>
            <button
              type="button"
              className="timeline__today"
              title={todayHint}
              onClick={() => {
                onToday();
                setOpen(false);
              }}
            >
              <Icon name="today" />
              Aujourd'hui
            </button>
          </div>
          <DatePicker value={value} periods={periods} onChange={onChange} />
        </div>
      )}
    </div>
  );
}
