import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '../../api/errors';
import { useUiStore } from '../../store/uiStore';
import { parseLigneId } from '../../utils/network';
import { type StationNames, ligneLabel } from '../../utils/placeNames';
import type { NetworkState, SourceSerie, TimelineRange, UiConfig } from '../../types/api';
import {
  DAY_MS,
  HOUR_MS,
  PLAY_STEP_MS,
  type Span,
  type TimelineZoom,
  ZOOM_LABELS,
  clamp,
  equivalentIn,
  followWindow,
  formatHour,
  formatLongDate,
  formatShortDate,
  fromInputValue,
  parseIso,
  serieOf,
  toInputValue,
  toIso,
  toSpan,
  windowAround,
} from '../../utils/time';
import { Icon } from './icons';
import { Ruler } from './Ruler';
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
/** Cadence de la lecture automatique : un cran toutes les 350 ms. */
const PLAY_INTERVAL_MS = 350;

const yearOf = (ms: number) => new Date(ms).getUTCFullYear();

/**
 * Marge (fraction de la largeur) que la date garde avec les bords de la règle zoomée : en pas
 * à pas, en lecture ou à la molette, la fenêtre glisse avant que la date n'atteigne le bord.
 * Nulle pendant un glisser, pour que la règle ne bouge pas sous le pointeur.
 */
const FOLLOW_MARGIN = 0.15;

/**
 * Timeline flottante en bas de la carte : choix de la série (historique / prévision), règle
 * graduée à trois niveaux de zoom, saisie d'une date précise, pas à pas et lecture automatique.
 * La date choisie est stockée dans le store ; la carte se met à jour via `GET /network/state`.
 */
export function Timeline({ range, config, state, fetching, error, names }: TimelineProps) {
  const datetime = useUiStore((s) => s.datetime);
  const setDatetime = useUiStore((s) => s.setDatetime);
  const [zoom, setZoom] = useState<TimelineZoom>('annee');
  const [playing, setPlaying] = useState(false);
  const [storedWin, setStoredWin] = useState<Span | null>(null);
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const collapsed = useUiStore((s) => s.timelineCollapsed);
  const setCollapsed = useUiStore((s) => s.setTimelineCollapsed);
  const rootRef = useRef<HTMLElement>(null);
  const frame = useFloatingWindow(rootRef, !collapsed);

  const ms = parseIso(datetime ?? range.histo.debut);
  const serie = serieOf(ms, range) ?? 'histo';
  const spans = useMemo(() => ({ histo: toSpan(range.histo), prev: toSpan(range.prev) }), [range]);
  const period = spans[serie];

  // La fenêtre de la règle suit la date en glissant (pas de recentrage brutal). Elle est
  // mémorisée d'un rendu à l'autre : mise à jour pendant le rendu, motif documenté par React.
  const win = followWindow(storedWin, ms, zoom, period, dragging ? 0 : FOLLOW_MARGIN);
  if (win !== storedWin) setStoredWin(win);
  /** Repart d'une fenêtre centrée sur la prochaine date (saut lointain, changement de série). */
  const recenter = () => setStoredWin(null);

  const go = (next: number) => {
    setDraft(null);
    setDatetime(toIso(clamp(next, period.start, period.end)));
  };
  const step = (delta: number) => {
    setPlaying(false);
    go(ms + delta);
  };

  // Lecture automatique, arrêtée en fin de période.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const current = useUiStore.getState().datetime;
      if (!current) return;
      const next = parseIso(current) + PLAY_STEP_MS[zoom];
      if (next > period.end) setPlaying(false);
      else useUiStore.getState().setDatetime(toIso(next));
    }, PLAY_INTERVAL_MS);
    return () => clearInterval(id);
  }, [playing, zoom, period.end]);

  const togglePlay = () => {
    if (!playing && ms >= period.end) go(period.start);
    setPlaying((p) => !p);
  };

  const switchSerie = (target: SourceSerie) => {
    if (target === serie) return;
    setPlaying(false);
    recenter();
    setDraft(null);
    setDatetime(toIso(equivalentIn(ms, period, spans[target])));
  };

  /**
   * Barre d'aperçu de la période (zooms Mois / Semaine) : on attrape la fenêtre et on la fait
   * glisser comme une barre de défilement ; la date suit, à la même place dans la fenêtre.
   * Un clic à côté de la fenêtre y saute, puis le glisser continue depuis là.
   */
  const onOverviewPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.currentTarget;
    const rect = target.getBoundingClientRect();
    if (rect.width === 0) return;
    target.setPointerCapture(e.pointerId);
    const len = period.end - period.start;
    const at = period.start + clamp((e.clientX - rect.left) / rect.width, 0, 1) * len;
    const grabbed = at >= win.start && at <= win.end;
    const baseWin = grabbed ? win : windowAround(at, zoom, period);
    const baseDate = grabbed ? ms : roundToHour(at);
    setPlaying(false);
    setDragging(true);
    setStoredWin(baseWin);
    go(baseDate);

    const x0 = e.clientX;
    const move = (ev: globalThis.PointerEvent) => {
      const raw = ((ev.clientX - x0) / rect.width) * len;
      const d = clamp(
        Math.round(raw / HOUR_MS) * HOUR_MS,
        period.start - baseWin.start,
        period.end - baseWin.end,
      );
      setStoredWin({ start: baseWin.start + d, end: baseWin.end + d });
      go(baseDate + d);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setDragging(false);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  /** Barre de progression du mode réduit : clic ou glisser pour se déplacer dans la période. */
  const onProgressPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setPlaying(false);
    recenter();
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

  // Saisie précise : appliquée dès qu'elle est complète et dans une période couverte.
  const draftMs = draft === null ? null : fromInputValue(draft);
  const draftInvalid = draft !== null && (draftMs === null || serieOf(draftMs, range) === null);
  const onInput = (value: string) => {
    const t = fromInputValue(value);
    if (t !== null && serieOf(t, range) !== null) {
      setPlaying(false);
      recenter();
      setDraft(null);
      setDatetime(toIso(t));
    } else {
      setDraft(value);
    }
  };

  const horsService = state?.lignes.filter((l) => l.etat !== 'disponible') ?? [];
  const stale = fetching || (state !== undefined && state.datetime !== datetime);
  const periodPct = (t: number) => ((t - period.start) / (period.end - period.start)) * 100;
  const overview = { left: periodPct(win.start), width: periodPct(win.end) - periodPct(win.start) };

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
      <span className="timeline__hour">{formatHour(ms)}</span>
    </div>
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
        {statusChip}

        <div className="timeline__spacer" />

        <label className={`timeline__field${draftInvalid ? ' timeline__field--invalid' : ''}`}>
          <Icon name="calendar" />
          <span className="sr-only">Aller à une date précise</span>
          <input
            type="datetime-local"
            step={3600}
            min={toInputValue(spans.histo.start)}
            max={toInputValue(spans.prev.end)}
            value={draft ?? toInputValue(ms)}
            onChange={(e) => onInput(e.target.value)}
            onBlur={() => setDraft(null)}
            aria-invalid={draftInvalid}
            aria-describedby={draftInvalid ? 'timeline-date-error' : undefined}
          />
        </label>

        <div className="segmented segmented--small" role="radiogroup" aria-label="Zoom de la règle">
          {(Object.keys(ZOOM_LABELS) as TimelineZoom[]).map((z) => (
            <button
              key={z}
              type="button"
              role="radio"
              aria-checked={zoom === z}
              className="segmented__item"
              onClick={() => {
                setZoom(z);
                recenter();
              }}
            >
              {ZOOM_LABELS[z]}
            </button>
          ))}
        </div>
      </div>

      <div className="timeline__bottom">
        <div className="timeline__controls">
          <IconButton icon="prevDay" label="Reculer d'un jour" onClick={() => step(-DAY_MS)} />
          <IconButton icon="prev" label="Reculer d'une heure" onClick={() => step(-HOUR_MS)} />
          {playButton}
          <IconButton icon="next" label="Avancer d'une heure" onClick={() => step(HOUR_MS)} />
          <IconButton icon="nextDay" label="Avancer d'un jour" onClick={() => step(DAY_MS)} />
        </div>

        <div className="timeline__rulers">
          <div className={`overview-row${zoom === 'annee' ? ' overview-row--hidden' : ''}`}>
            <span className="overview-row__range">
              {formatShortDate(win.start)} – {formatShortDate(win.end)}
            </span>
            <div
              className={`overview${dragging ? ' overview--dragging' : ''}`}
              onPointerDown={onOverviewPointerDown}
              title="Glisser la fenêtre pour parcourir l'année · cliquer pour y sauter"
              aria-hidden="true"
            >
              <div
                className="overview__window"
                style={{ left: `${overview.left}%`, width: `${overview.width}%` }}
              />
              <div className="overview__cursor" style={{ left: `${periodPct(ms)}%` }} />
            </div>
          </div>
          <Ruler
            win={win}
            period={period}
            zoom={zoom}
            value={ms}
            onChange={(t) => {
              setPlaying(false);
              go(t);
            }}
            onTogglePlay={togglePlay}
            onDragChange={setDragging}
          />
        </div>
      </div>

      {draftInvalid && (
        <p id="timeline-date-error" className="timeline__message timeline__message--warn">
          Aucune donnée à cette date : historique du {formatLongDate(spans.histo.start)} au{' '}
          {formatLongDate(spans.histo.end)}, prévision du {formatLongDate(spans.prev.start)} au{' '}
          {formatLongDate(spans.prev.end)}.
        </p>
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

const roundToHour = (t: number) => Math.round(t / HOUR_MS) * HOUR_MS;
