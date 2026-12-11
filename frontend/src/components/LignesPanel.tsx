import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useUiStore } from '../store/uiStore';
import { Repliable } from './Repliable';
import type { EtatLigne, LigneFeature, LigneState, NetworkState, UiConfig } from '../types/api';
import { boundsOf } from '../utils/geo';
import { type StationNames, ligneLabel } from '../utils/placeNames';
import { formatHour, formatShortDate, parseIso } from '../utils/time';

interface LignesPanelProps {
  config: UiConfig;
  lignes: LigneFeature[];
  names: StationNames;
  /** État à la date de la timeline ; absent pendant le premier chargement. */
  state: NetworkState | undefined;
}

interface Row {
  feature: LigneFeature;
  id: string;
  /** « Corte – Calacuccia » */
  label: string;
  etat: EtatLigne;
  info: LigneState | undefined;
}

/** Ordre d'affichage : les états les plus graves d'abord. */
const ETAT_ORDER: EtatLigne[] = ['indisponible', 'consigne', 'fictif', 'special', 'disponible'];

/**
 * État de chaque ligne à la date choisie sur la timeline : synthèse, lignes hors service en tête,
 * lignes en service repliées. Survol d'une ligne → mise en évidence sur la carte ;
 * clic → sélection et cadrage. Un clic sur une ligne de la carte la sélectionne ici aussi.
 */
export function LignesPanel({ config, lignes, names, state }: LignesPanelProps) {
  const selected = useUiStore((s) => s.selectedLigne);
  const selectLigne = useUiStore((s) => s.selectLigne);
  const hoverLigne = useUiStore((s) => s.hoverLigne);
  const focusOn = useUiStore((s) => s.focusOn);
  const [filter, setFilter] = useState('');
  const [showInService, setShowInService] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(() => {
    const byId = new Map(state?.lignes.map((l) => [l.id, l]));
    return lignes
      .map((feature) => {
        const info = byId.get(feature.properties.id);
        const { id, poste_a, poste_b } = feature.properties;
        const label = ligneLabel(poste_a, poste_b, names);
        return { feature, id, label, etat: info?.etat ?? 'disponible', info };
      })
      .sort(
        (a, b) =>
          ETAT_ORDER.indexOf(a.etat) - ETAT_ORDER.indexOf(b.etat) ||
          a.label.localeCompare(b.label, 'fr') ||
          a.id.localeCompare(b.id),
      );
  }, [lignes, names, state]);

  const counts = useMemo(() => {
    const c: Record<EtatLigne, number> = {
      indisponible: 0,
      consigne: 0,
      fictif: 0,
      special: 0,
      disponible: 0,
    };
    for (const r of rows) c[r.etat] += 1;
    return c;
  }, [rows]);

  const query = filter.trim().toLowerCase();
  // Recherche sur le nom des communes comme sur l'identifiant anonymisé.
  const visible = query
    ? rows.filter((r) => `${r.label} ${r.id}`.toLowerCase().includes(query))
    : rows;
  const horsService = visible.filter((r) => r.etat !== 'disponible');
  const enService = visible.filter((r) => r.etat === 'disponible');
  // Une recherche ou une sélection faite sur la carte déplie les lignes en service.
  const selectedInService = enService.some((r) => r.id === selected);
  const inServiceOpen = showInService || query !== '' || selectedInService;

  // Sélection venue de la carte : on fait défiler la liste jusqu'à la ligne.
  useEffect(() => {
    if (!selected) return;
    listRef.current
      ?.querySelector(`[data-ligne="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selected]);

  const onRowClick = (row: Row) => {
    if (selected === row.id) {
      selectLigne(null);
      return;
    }
    selectLigne(row.id);
    focusOn(boundsOf(row.feature.geometry.coordinates));
  };

  const when = state ? parseIso(state.datetime) : null;
  const total = rows.length;

  return (
    <Repliable
      id="lignes"
      titre="État des lignes"
      className="lignes-panel"
      extra={
        when === null ? undefined : (
          <span className="lignes-panel__when">
            {formatShortDate(when)} · {formatHour(when)}
          </span>
        )
      }
    >
      {!state ? (
        <p className="lignes-panel__empty">Chargement de l'état du réseau…</p>
      ) : (
        <>
          <div className="etat-bar" role="img" aria-label={summaryLabel(counts, config)}>
            {ETAT_ORDER.filter((e) => counts[e] > 0).map((e) => (
              <span
                key={e}
                className="etat-bar__segment"
                style={{ flexGrow: counts[e], background: config.states[e].color }}
                title={`${config.states[e].label} : ${counts[e]}`}
              />
            ))}
          </div>
          <ul className="etat-counts">
            {ETAT_ORDER.filter((e) => counts[e] > 0 || e === 'disponible').map((e) => (
              <li key={e}>
                <span className="etat-counts__dot" style={{ background: config.states[e].color }} />
                {config.states[e].label} <strong>{counts[e]}</strong>
              </li>
            ))}
            <li className="etat-counts__total">/ {total}</li>
          </ul>

          <input
            type="search"
            className="lignes-panel__search"
            placeholder="Filtrer, ex. Corte"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filtrer les lignes"
          />

          <div className="lignes-panel__list" ref={listRef} onMouseLeave={() => hoverLigne(null)}>
            <h3 className="lignes-panel__group">
              Hors service <span>{horsService.length}</span>
            </h3>
            {horsService.length === 0 ? (
              <p className="lignes-panel__empty lignes-panel__empty--ok">
                {query
                  ? 'Aucune ligne hors service ne correspond.'
                  : 'Toutes les lignes sont en service.'}
              </p>
            ) : (
              <LigneList
                rows={horsService}
                config={config}
                selected={selected}
                onHover={hoverLigne}
                onClick={onRowClick}
              />
            )}

            <button
              type="button"
              className="lignes-panel__group lignes-panel__toggle"
              aria-expanded={inServiceOpen}
              onClick={() => setShowInService((v) => !v)}
              disabled={query !== '' || selectedInService}
            >
              <span className="lignes-panel__chevron" aria-hidden="true" />
              En service <span>{enService.length}</span>
            </button>
            {inServiceOpen && (
              <LigneList
                rows={enService}
                config={config}
                selected={selected}
                onHover={hoverLigne}
                onClick={onRowClick}
              />
            )}
          </div>
        </>
      )}
    </Repliable>
  );
}

function summaryLabel(counts: Record<EtatLigne, number>, config: UiConfig): string {
  return ETAT_ORDER.filter((e) => counts[e] > 0)
    .map((e) => `${counts[e]} ${config.states[e].label.toLowerCase()}`)
    .join(', ');
}

interface LigneListProps {
  rows: Row[];
  config: UiConfig;
  selected: string | null;
  onHover: (id: string | null) => void;
  onClick: (row: Row) => void;
}

const ORIGINE_SHORT = {
  serie: 'série',
  evenement: 'planifiée',
  manuel: 'enregistrée',
  fictif: 'simulée',
  surcharge: 'surcharge',
} as const;

function LigneList({ rows, config, selected, onHover, onClick }: LigneListProps) {
  return (
    <ul className="lignes-list">
      {rows.map((row) => {
        const { label, color } = config.states[row.etat];
        const off = row.etat !== 'disponible';
        const { circuit } = row.feature.properties;
        return (
          <li key={row.id}>
            <button
              type="button"
              data-ligne={row.id}
              className={`ligne-row${off ? ' ligne-row--off' : ''}`}
              style={{ '--etat': color } as CSSProperties}
              aria-pressed={selected === row.id}
              onMouseEnter={() => onHover(row.id)}
              onFocus={() => onHover(row.id)}
              onBlur={() => onHover(null)}
              onClick={() => onClick(row)}
              title={`${row.label}${circuit ? ` (${circuit})` : ''} — ${label} — ${row.id}${row.info?.transit_mw != null ? ` — ${row.info.transit_mw.toFixed(1)} MW` : ''}`}
            >
              <span className="ligne-row__swatch" aria-hidden="true" />
              <span className="ligne-row__id">
                {row.label}
                {circuit && <span className="ligne-row__circuit">{circuit}</span>}
              </span>
              {off ? (
                <span className="ligne-row__state">
                  {label}
                  {row.info && <small>{ORIGINE_SHORT[row.info.origine]}</small>}
                </span>
              ) : (
                row.info?.transit_mw != null && (
                  <span className="ligne-row__mw">{row.info.transit_mw.toFixed(0)} MW</span>
                )
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
