import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '../../api/errors';
import { type TimelineMode, useUiStore } from '../../store/uiStore';
import { parseLigneId } from '../../utils/network';
import { type StationNames, ligneLabel } from '../../utils/placeNames';
import type { NetworkState, SourceSerie, TimelineRange, UiConfig } from '../../types/api';
import {
  DAY_MS,
  HOUR_MS,
  type Span,
  WEEK_MS,
  clamp,
  equivalentIn,
  moveMark,
  presentIn,
  formatHour,
  formatLongDate,
  formatShortDate,
  parseIso,
  serieOf,
  toIso,
  toSpan,
} from '../../utils/time';
import { DatePicker } from './DatePicker';
import { Icon } from './icons';
import { Ruler } from './Ruler';
import { useMenu } from './useMenu';
import { useFloatingWindow } from './useFloatingWindow';

interface TimelineProps {
  range: TimelineRange;
  config: UiConfig;
  names: StationNames;
  /** État affiché sur la carte (peut être celui de la date précédente pendant un chargement). */
  state: NetworkState | undefined;
  fetching: boolean;
  error: unknown;
}

const SERIE_LABELS: Record<SourceSerie, string> = { histo: 'Historique', prev: 'Prévision' };
const MODE_LABELS: Record<TimelineMode, string> = { date: 'Date', timelapse: 'Timelapse' };
const MODE_HINTS: Record<TimelineMode, string> = {
  date: 'Choisir une date : année, mois, jour',
  timelapse: 'Rejouer une période, du point d’entrée au point de sortie',
};
/** Cadence de la lecture automatique : un cran toutes les 350 ms. */
const PLAY_INTERVAL_MS = 350;

const yearOf = (ms: number) => new Date(ms).getUTCFullYear();

/** Pas de la lecture automatique. */
type PlayStep = 'heure' | 'jour' | 'semaine';
const PLAY_STEPS: Record<PlayStep, { ms: number; label: string }> = {
  heure: { ms: HOUR_MS, label: '1 h' },
  jour: { ms: DAY_MS, label: '1 jour' },
  semaine: { ms: WEEK_MS, label: '1 sem.' },
};

/**
 * Timeline flottante en bas de la carte, en deux onglets :
 *  - « Date » : année (flèches ou menu), slider des mois, menu des jours ;
 *  - « Timelapse » : lecture automatique entre un point d'entrée et un point de sortie,
 *    placés sur la règle (drapeaux E / S) ou choisis dans leur menu.
 * Communs : série (historique / prévision), pas à pas.
 * La date choisie est stockée dans le store ; la carte se met à jour via `GET /network/state`.
 */
export function Timeline({ range, config, state, fetching, error, names }: TimelineProps) {
  const datetime = useUiStore((s) => s.datetime);
  const setDatetime = useUiStore((s) => s.setDatetime);
  const [playing, setPlaying] = useState(false);
  /** Heure de référence du bouton « Aujourd'hui », relue à chaque clic. */
  const [today, setToday] = useState(() => Date.now());
  const [playStep, setPlayStep] = useState<PlayStep>('jour');
  /** Points d'entrée / sortie par série (`null` : toute la période). */
  const [marksBySerie, setMarksBySerie] = useState<Record<SourceSerie, Span | null>>({
    histo: null,
    prev: null,
  });
  const mode = useUiStore((s) => s.timelineMode);
  const setMode = useUiStore((s) => s.setTimelineMode);
  const collapsed = useUiStore((s) => s.timelineCollapsed);
  const setCollapsed = useUiStore((s) => s.setTimelineCollapsed);
  const rootRef = useRef<HTMLElement>(null);
  const frame = useFloatingWindow(rootRef, !collapsed);

  const ms = parseIso(datetime ?? range.histo.debut);
  const serie = serieOf(ms, range) ?? 'histo';
  const spans = useMemo(() => ({ histo: toSpan(range.histo), prev: toSpan(range.prev) }), [range]);
  const period = spans[serie];
  const periods = useMemo(() => [spans.histo, spans.prev], [spans]);

  const marks = marksBySerie[serie] ?? period;
  const setMarks = (next: Span) => setMarksBySerie((m) => ({ ...m, [serie]: next }));

  const go = (next: number) => {
    setDatetime(toIso(clamp(next, period.start, period.end)));
  };
  const step = (delta: number) => {
    setPlaying(false);
    go(ms + delta);
  };

  // Lecture automatique, de l'entrée à la sortie.
  const stepMs = PLAY_STEPS[playStep].ms;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const current = useUiStore.getState().datetime;
      if (!current) return;
      const next = parseIso(current) + stepMs;
      if (next >= marks.end) {
        useUiStore.getState().setDatetime(toIso(marks.end));
        setPlaying(false);
      } else {
        useUiStore.getState().setDatetime(toIso(next));
      }
    }, PLAY_INTERVAL_MS);
    return () => clearInterval(id);
  }, [playing, stepMs, marks.end]);

  const togglePlay = () => {
    if (!playing && (ms < marks.start || ms >= marks.end)) go(marks.start);
    setPlaying((p) => !p);
  };

  const switchSerie = (target: SourceSerie) => {
    if (target === serie) return;
    setPlaying(false);
    setDatetime(toIso(equivalentIn(ms, period, spans[target])));
  };

  /** Barre de progression du mode réduit : clic ou glisser pour se déplacer dans la période. */
  const onProgressPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setPlaying(false);
    const seek = (clientX: number) => {
      const rect = target.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      go(period.start + ratio * (period.end - period.start));
    };
    seek(e.clientX);
    const move = (ev: globalThis.PointerEvent) => seek(ev.clientX);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  /** Saut vers une date choisie dans le sélecteur, éventuellement dans l'autre série. */
  const jump = (t: number) => {
    setPlaying(false);
    setDatetime(toIso(t));
  };

  const horsService = state?.lignes.filter((l) => l.etat !== 'disponible') ?? [];
  const stale = fetching || (state !== undefined && state.datetime !== datetime);
  const periodPct = (t: number) => ((t - period.start) / (period.end - period.start)) * 100;

  const playButton = (
    <button
      type="button"
      className="timeline__play"
      onClick={togglePlay}
      aria-label={playing ? 'Arrêter la lecture' : 'Lire la période'}
      title={playing ? 'Arrêter (Espace)' : 'Lecture (Espace)'}
    >
      <Icon name={playing ? 'pause' : 'play'} />
    </button>
  );
  // Barre de titre de la fenêtre : poignée de déplacement et boutons, séparés du contenu pour
  // qu'ils ne passent jamais à la ligne quand la fenêtre rétrécit.
  const chrome = (
    <div
      className="timeline__chrome"
      onPointerDown={frame.startMove}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) frame.dock();
      }}
      title="Glisser pour déplacer · double-clic pour ancrer en bas"
    >
      <span className="timeline__grip" aria-hidden="true" />
      <div className="timeline__chrome-actions">
        {!frame.docked && (
          <IconButton icon="dock" label="Ancrer en bas de la carte" onClick={frame.dock} small />
        )}
        <IconButton
          icon={collapsed ? 'expand' : 'collapse'}
          label={collapsed ? 'Agrandir la timeline' : 'Réduire la timeline'}
          onClick={() => setCollapsed(!collapsed)}
          small
        />
      </div>
    </div>
  );
  const sectionProps = {
    ref: rootRef,
    'data-serie': serie,
    'data-floating': frame.docked ? undefined : '',
    'data-active': frame.active ?? undefined,
    style: frame.style,
  };
  const now = (
    <div className="timeline__now" aria-live="polite">
      <span className="timeline__date">{formatLongDate(ms)}</span>
      <span className="hour-select">
        <button
          type="button"
          className="hour-select__arrow"
          aria-label="Heure précédente"
          title="Heure précédente"
          disabled={ms <= period.start}
          onClick={() => step(-HOUR_MS)}
        >
          <Icon name="prev" />
        </button>
        <span className="timeline__hour">{formatHour(ms)}</span>
        <button
          type="button"
          className="hour-select__arrow"
          aria-label="Heure suivante"
          title="Heure suivante"
          disabled={ms >= period.end}
          onClick={() => step(HOUR_MS)}
        >
          <Icon name="next" />
        </button>
      </span>
    </div>
  );
  // Aujourd'hui : la vraie date si elle a des données, sinon le même jour dans l'année
  // couverte la plus proche (l'historique, pour une analyse N-1).
  const present = presentIn(today, periods);
  const presentIsReal = present === Math.floor(today / HOUR_MS) * HOUR_MS;
  const todayButton = (
    <button
      type="button"
      className="timeline__today"
      aria-pressed={ms === present}
      onClick={() => {
        const latest = presentIn(Date.now(), periods);
        setToday(Date.now());
        jump(latest);
      }}
      title={
        presentIsReal
          ? `Revenir à aujourd'hui (${formatShortDate(present)}, ${formatHour(present)})`
          : `Pas de données pour aujourd'hui : même jour et même heure en ${yearOf(present)} (${formatShortDate(present)}, ${formatHour(present)})`
      }
    >
      <Icon name="today" />
      Aujourd'hui
    </button>
  );
  const statusChip = (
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
  );

  if (collapsed) {
    return (
      <section
        {...sectionProps}
        className="timeline timeline--compact"
        aria-label="Timeline (réduite)"
      >
        {chrome}
        <div className="timeline__top">
          <div className="timeline__controls">
            <IconButton icon="prev" label="Reculer d'une heure" onClick={() => step(-HOUR_MS)} />
            {playButton}
            <IconButton icon="next" label="Avancer d'une heure" onClick={() => step(HOUR_MS)} />
          </div>
          <span className={`serie-badge serie-badge--${serie}`}>
            {SERIE_LABELS[serie]} {yearOf(period.start)}
          </span>
          {now}
          {todayButton}
          {statusChip}
        </div>
        <div
          className="timeline__progress"
          onPointerDown={onProgressPointerDown}
          title="Cliquer ou glisser pour se déplacer dans la période"
          aria-hidden="true"
        >
          <div className="timeline__progress-fill" style={{ width: `${periodPct(ms)}%` }} />
        </div>
      </section>
    );
  }

  return (
    <section {...sectionProps} className="timeline" aria-label="Timeline">
      {chrome}
      <div
        className="timeline__resize timeline__resize--w"
        onPointerDown={frame.startResize('w')}
        title="Redimensionner"
        aria-hidden="true"
      />
      <div
        className="timeline__resize timeline__resize--e"
        onPointerDown={frame.startResize('e')}
        title="Redimensionner"
        aria-hidden="true"
      />
      <div className="timeline__top">
        <div className="timeline__tabs" role="tablist" aria-label="Mode de la timeline">
          {(['date', 'timelapse'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className="timeline__tab"
              title={MODE_HINTS[m]}
              onClick={() => {
                if (m === 'date') setPlaying(false);
                setMode(m);
              }}
            >
              <Icon name={m === 'date' ? 'calendar' : 'play'} />
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>

        <div className="segmented" role="radiogroup" aria-label="Série de données">
          {(['histo', 'prev'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={serie === s}
              className={`segmented__item segmented__item--${s}`}
              onClick={() => switchSerie(s)}
            >
              {SERIE_LABELS[s]}
              <span className="segmented__year">{yearOf(spans[s].start)}</span>
            </button>
          ))}
        </div>

        {now}
        {todayButton}
        {statusChip}

        <div className="timeline__spacer" />
      </div>

      {mode === 'date' ? (
        <div className="timeline__bottom timeline__bottom--date">
          <div className="timeline__controls timeline__controls--stack">
            <div>
              <IconButton icon="prevDay" label="Reculer d'un jour" onClick={() => step(-DAY_MS)} />
              <IconButton icon="nextDay" label="Avancer d'un jour" onClick={() => step(DAY_MS)} />
            </div>
            <div>
              <IconButton icon="prev" label="Reculer d'une heure" onClick={() => step(-HOUR_MS)} />
              <IconButton icon="next" label="Avancer d'une heure" onClick={() => step(HOUR_MS)} />
            </div>
          </div>
          <DatePicker value={ms} periods={periods} onChange={jump} />
        </div>
      ) : (
        <div className="timeline__lapse">
          <div className="timeline__lapse-bar">
            {playButton}
            <MarkField
              label="Entrée"
              value={marks.start}
              period={period}
              onChange={(t) => setMarks(moveMark(marks, 'start', t, period))}
            />
            <span className="timeline__lapse-arrow" aria-hidden="true">
              →
            </span>
            <MarkField
              label="Sortie"
              value={marks.end}
              period={period}
              onChange={(t) => setMarks(moveMark(marks, 'end', t, period))}
            />
            {marksBySerie[serie] !== null && (
              <button
                type="button"
                className="timeline__link"
                onClick={() => setMarksBySerie((m) => ({ ...m, [serie]: null }))}
              >
                Toute la période
              </button>
            )}
            <div className="timeline__spacer" />
            <span className="timeline__lapse-caption">Pas</span>
            <div
              className="segmented segmented--small"
              role="radiogroup"
              aria-label="Pas de lecture"
            >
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
          <Ruler
            win={period}
            period={period}
            zoom="annee"
            value={ms}
            onChange={(t) => {
              setPlaying(false);
              go(t);
            }}
            onTogglePlay={togglePlay}
            marks={marks}
            onMarksChange={setMarks}
          />
        </div>
      )}

      {error !== null && error !== undefined && (
        <p className="timeline__message timeline__message--error" role="alert">
          État du réseau indisponible : {errorMessage(error)}
        </p>
      )}
    </section>
  );
}

interface IconButtonProps {
  icon: 'prev' | 'next' | 'prevDay' | 'nextDay' | 'collapse' | 'expand' | 'dock';
  label: string;
  onClick: () => void;
  small?: boolean;
}

function IconButton({ icon, label, onClick, small }: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-button${small ? ' icon-button--small' : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} />
    </button>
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

interface MarkFieldProps {
  label: string;
  value: number;
  period: Span;
  onChange: (ms: number) => void;
}

/** Point d'entrée ou de sortie : un bouton qui ouvre le sélecteur année / mois / jour. */
function MarkField({ label, value, period, onChange }: MarkFieldProps) {
  const { open, setOpen, ref } = useMenu();
  return (
    <div className="mark-field" ref={ref}>
      <button
        type="button"
        className="mark-field__button"
        aria-expanded={open}
        aria-label={`${label} : ${formatShortDate(value)}, modifier`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="mark-field__caption">{label}</span>
        <span className="mark-field__value">{formatShortDate(value)}</span>
      </button>
      {open && (
        <div
          className="mark-field__popover"
          role="dialog"
          aria-label={`Choisir la date d'${label.toLowerCase()}`}
        >
          <DatePicker value={value} periods={[period]} onChange={onChange} />
        </div>
      )}
    </div>
  );
}
