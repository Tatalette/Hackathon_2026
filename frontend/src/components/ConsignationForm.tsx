/**
 * Formulaire de consignation d'une ligne HTB, ouvert par clic droit sur une ligne (en mode
 * normal comme en simulation) : date et heure de début, date et heure de fin, raison.
 * La consignation est enregistrée par le backend (`POST /consignations`).
 */
import { useState } from 'react';
import { useCreerConsignation } from '../api/queries';
import { useUiStore } from '../store/uiStore';
import { HOUR_MS, fromInputValue, parseIso, toIso } from '../utils/time';

/** Durée proposée par défaut (une journée de travaux). */
const DUREE_DEFAUT_MS = 8 * HOUR_MS;

/** `2025-03-14T10:00:00` → [`2025-03-14`, `10`]. */
function decouper(ms: number): [string, string] {
  const iso = toIso(ms);
  return [iso.slice(0, 10), iso.slice(11, 13)];
}

/** Date (`AAAA-MM-JJ`) + heure (0–23) → millisecondes ; `null` si incomplet. */
function lire(date: string, heure: string): number | null {
  return fromInputValue(`${date}T${heure.padStart(2, '0')}:00`);
}

const HEURES = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));

export function ConsignationForm({
  ligneId,
  titre,
  onFermer,
  onConsignee,
}: {
  ligneId: string;
  titre: string;
  onFermer: () => void;
  /** Appelé une fois la consignation enregistrée, avant la fermeture. */
  onConsignee?: () => void;
}) {
  const creer = useCreerConsignation();
  const [initial] = useState(() => {
    const dt = useUiStore.getState().datetime;
    const debut = dt ? parseIso(dt) : Date.now();
    return { debut: decouper(debut), fin: decouper(debut + DUREE_DEFAUT_MS) };
  });
  const [dateDebut, setDateDebut] = useState(initial.debut[0]);
  const [heureDebut, setHeureDebut] = useState(initial.debut[1]);
  const [dateFin, setDateFin] = useState(initial.fin[0]);
  const [heureFin, setHeureFin] = useState(initial.fin[1]);
  const [raison, setRaison] = useState('');

  const debut = lire(dateDebut, heureDebut);
  const fin = lire(dateFin, heureFin);
  const erreur =
    debut === null || fin === null
      ? 'Dates incomplètes.'
      : fin < debut
        ? 'La fin précède le début.'
        : null;

  return (
    <form
      className="sim-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (debut === null || fin === null || erreur) return;
        creer.mutate(
          { ligne_id: ligneId, debut: toIso(debut), fin: toIso(fin), motif: raison.trim() },
          {
            onSuccess: () => {
              onConsignee?.();
              onFermer();
            },
          },
        );
      }}
    >
      <p className="sim-menu__titre">{titre}</p>
      <div className="sim-form__ligne">
        <label className="sim-form__champ">
          <span>Début : date</span>
          <input
            type="date"
            className="sim-menu__champ"
            value={dateDebut}
            required
            onChange={(e) => setDateDebut(e.target.value)}
          />
        </label>
        <label className="sim-form__champ sim-form__champ--heure">
          <span>Heure</span>
          <select
            className="sim-menu__champ"
            value={heureDebut}
            onChange={(e) => setHeureDebut(e.target.value)}
          >
            {HEURES.map((h) => (
              <option key={h} value={h}>
                {h}:00
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="sim-form__ligne">
        <label className="sim-form__champ">
          <span>Fin : date</span>
          <input
            type="date"
            className="sim-menu__champ"
            value={dateFin}
            required
            onChange={(e) => setDateFin(e.target.value)}
          />
        </label>
        <label className="sim-form__champ sim-form__champ--heure">
          <span>Heure</span>
          <select
            className="sim-menu__champ"
            value={heureFin}
            onChange={(e) => setHeureFin(e.target.value)}
          >
            {HEURES.map((h) => (
              <option key={h} value={h}>
                {h}:00
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="sim-form__champ">
        <span>Raison</span>
        <input
          className="sim-menu__champ"
          value={raison}
          maxLength={200}
          placeholder="Travaux, maintenance, élagage…"
          autoFocus
          onChange={(e) => setRaison(e.target.value)}
        />
      </label>
      {(erreur ?? creer.error) && (
        <p className="sim-form__erreur" role="alert">
          {erreur ?? creer.error?.message}
        </p>
      )}
      <div className="sim-menu__actions">
        <button type="button" className="sim-menu__bouton" onClick={onFermer}>
          Annuler
        </button>
        <button
          type="submit"
          className="sim-menu__bouton sim-menu__bouton--ok"
          disabled={erreur !== null || creer.isPending}
        >
          {creer.isPending ? 'Enregistrement…' : 'Consigner'}
        </button>
      </div>
    </form>
  );
}
