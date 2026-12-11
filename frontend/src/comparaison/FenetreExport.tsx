/**
 * Fenêtre d'export de la comparaison : choix des deux états (ceux qui ont une date), puis, pour
 * le tableau, du format (ODS / CSV) et de la période (jour, semaine, mois).
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormatComparaison, PeriodeComparaison } from '../types/api';
import { exporterImages, exporterTableau } from './export';
import { etatsDates, libelleDate, nomEtat, useComparaisonStore } from './store';

export type TypeExport = 'images' | 'tableau';

const PERIODES: { valeur: PeriodeComparaison; libelle: string }[] = [
  { valeur: 'jour', libelle: 'Jour' },
  { valeur: 'semaine', libelle: 'Semaine' },
  { valeur: 'mois', libelle: 'Mois' },
];
const FORMATS: { valeur: FormatComparaison; libelle: string }[] = [
  { valeur: 'ods', libelle: 'ODS' },
  { valeur: 'csv', libelle: 'CSV' },
];

interface Props {
  type: TypeExport;
  onClose: () => void;
}

export function FenetreExport({ type, onClose }: Props) {
  const etats = useComparaisonStore((s) => s.etats);
  const simulation = useComparaisonStore((s) => s.simulation);
  const dates = etatsDates(etats);
  const [premier, setPremier] = useState(dates[0]?.numero ?? 0);
  const [second, setSecond] = useState(dates[1]?.numero ?? 0);
  const [format, setFormat] = useState<FormatComparaison>('ods');
  const [periode, setPeriode] = useState<PeriodeComparaison>('jour');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const a = dates.find((e) => e.numero === premier);
  const b = dates.find((e) => e.numero === second);
  const pret = a !== undefined && b !== undefined && premier !== second;

  const exporter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!a || !b || !pret) return;
    setEnCours(true);
    setErreur(null);
    try {
      if (type === 'images') await exporterImages([a, b]);
      else await exporterTableau([a, b], periode, format);
      onClose();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    } finally {
      setEnCours(false);
    }
  };

  const choix = (valeur: number, onChange: (n: number) => void, libelle: string) => (
    <label>
      {libelle}
      <select value={valeur} onChange={(e) => onChange(Number(e.target.value))}>
        {etats.map((etat) => (
          <option key={etat.numero} value={etat.numero} disabled={!etat.datetime}>
            {nomEtat(etat.numero)}
            {etat.numero === simulation ? ' (simulation)' : ''} —{' '}
            {etat.datetime ? libelleDate(etat.datetime) : 'sans date'}
          </option>
        ))}
      </select>
    </label>
  );

  return createPortal(
    <div className="modal-overlay" onClick={enCours ? undefined : onClose}>
      <div
        className="modal fenetre-export"
        role="dialog"
        aria-modal="true"
        aria-labelledby="comparaison-titre"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !enCours && onClose()}
      >
        <div className="modal__header">
          <h3 id="comparaison-titre" className="modal__title">
            {type === 'images' ? 'Exporter des images' : 'Exporter en ODS / CSV'}
          </h3>
          <button
            type="button"
            className="modal__close"
            aria-label="Fermer"
            disabled={enCours}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        <form className="modal__form" onSubmit={exporter}>
          {dates.length < 2 ? (
            <p className="modal__error">
              Il faut au moins deux états datés : cliquez sur une case, puis choisissez sa date dans
              la timeline.
            </p>
          ) : (
            <div className="modal__row">
              {choix(premier, setPremier, 'Premier état')}
              {choix(second, setSecond, 'Second état')}
            </div>
          )}
          {type === 'tableau' && (
            <>
              <div className="fenetre-export__champ">
                <span>Format</span>
                <div className="segmented" role="radiogroup" aria-label="Format">
                  {FORMATS.map((f) => (
                    <button
                      key={f.valeur}
                      type="button"
                      role="radio"
                      aria-checked={format === f.valeur}
                      className={`segmented__item${format === f.valeur ? ' is-active' : ''}`}
                      onClick={() => setFormat(f.valeur)}
                    >
                      {f.libelle}
                    </button>
                  ))}
                </div>
              </div>
              <div className="fenetre-export__champ">
                <span>Période (à compter de la date de chaque état)</span>
                <div className="segmented" role="radiogroup" aria-label="Période">
                  {PERIODES.map((p) => (
                    <button
                      key={p.valeur}
                      type="button"
                      role="radio"
                      aria-checked={periode === p.valeur}
                      className={`segmented__item${periode === p.valeur ? ' is-active' : ''}`}
                      onClick={() => setPeriode(p.valeur)}
                    >
                      {p.libelle}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {premier === second && dates.length >= 2 && (
            <p className="modal__error">Choisissez deux états différents.</p>
          )}
          {erreur && <p className="modal__error">{erreur}</p>}
          <button type="submit" className="modal__submit" disabled={!pret || enCours}>
            {enCours ? 'Export en cours…' : 'Exporter'}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
