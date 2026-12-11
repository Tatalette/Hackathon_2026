import { useMemo } from 'react';
import { useConsignations, useSupprimerConsignation } from '../api/queries';
import { useUiStore } from '../store/uiStore';
import type { ConsignationSaisie, LigneFeature } from '../types/api';
import { type StationNames, ligneLabel } from '../utils/placeNames';
import { formatHour, formatShortDate, parseIso } from '../utils/time';
import { Repliable } from './Repliable';

interface ConsignationsPanelProps {
  lignes: LigneFeature[];
  names: StationNames;
}

function formatInstant(iso: string): string {
  const ms = parseIso(iso);
  return `${formatShortDate(ms)} ${formatHour(ms)}`;
}

/**
 * Widget des consignations de lignes HTB saisies : celles en cours à la date de la timeline,
 * puis celles à venir. La saisie se fait par clic droit sur une ligne de la carte.
 */
export function ConsignationsPanel({ lignes, names }: ConsignationsPanelProps) {
  const datetime = useUiStore((s) => s.datetime);
  const setDatetime = useUiStore((s) => s.setDatetime);
  const consignations = useConsignations();
  const supprimer = useSupprimerConsignation();

  const labels = useMemo(
    () =>
      new Map(
        lignes.map((f) => [
          f.properties.id,
          ligneLabel(f.properties.poste_a, f.properties.poste_b, names),
        ]),
      ),
    [lignes, names],
  );

  const { enCours, aVenir } = useMemo(() => {
    const liste = consignations.data ?? [];
    if (!datetime) return { enCours: liste, aVenir: [] };
    // Comparaison de chaînes : toutes les dates sont au même format ISO.
    return {
      enCours: liste.filter((c) => c.debut <= datetime && datetime <= c.fin),
      aVenir: liste.filter((c) => c.debut > datetime),
    };
  }, [consignations.data, datetime]);

  const item = (c: ConsignationSaisie, avenir: boolean) => (
    <li key={c.id} className={`consignations__item${avenir ? ' consignations__item--avenir' : ''}`}>
      <button
        type="button"
        className="consignations__aller"
        title="Afficher le réseau au début de la consignation"
        onClick={() => setDatetime(c.debut)}
      >
        <strong>{labels.get(c.ligne_id) ?? c.ligne_id}</strong>
        <span>
          {formatInstant(c.debut)} → {formatInstant(c.fin)}
        </span>
        {c.motif && <em>{c.motif}</em>}
      </button>
      <button
        type="button"
        className="consignations__supprimer"
        aria-label="Supprimer la consignation"
        title="Supprimer la consignation"
        disabled={supprimer.isPending}
        onClick={() => supprimer.mutate(c.id)}
      >
        ×
      </button>
    </li>
  );

  return (
    <Repliable
      id="consignations"
      titre="Consignations"
      extra={
        enCours.length > 0 ? (
          <span className="consignations__compte" title="Consignations en cours">
            {enCours.length}
          </span>
        ) : null
      }
      className="consignations"
    >
      {consignations.isError && (
        <p className="consignations__erreur">Consignations indisponibles.</p>
      )}
      <p className="consignations__groupe">En cours</p>
      {enCours.length > 0 ? (
        <ul className="consignations__liste">{enCours.map((c) => item(c, false))}</ul>
      ) : (
        <p className="panel__hint">Aucune ligne consignée à cette date.</p>
      )}
      {aVenir.length > 0 && (
        <>
          <p className="consignations__groupe">À venir</p>
          <ul className="consignations__liste">{aVenir.map((c) => item(c, true))}</ul>
        </>
      )}
      <p className="panel__hint">Pour consigner une ligne : clic droit sur la ligne.</p>
    </Repliable>
  );
}
