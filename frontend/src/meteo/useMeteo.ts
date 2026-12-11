/**
 * Grille météo de la source choisie et heure affichée, partagées par le panneau et la carte.
 *
 * Prévision Open-Meteo : toute la période enregistrée côté serveur (m-3 → j+5) se parcourt ; la
 * grille n'est chargée que par fenêtres de trois jours (veille, jour et lendemain de l'heure
 * consultée). Scénario : toutes ses heures d'un coup.
 */
import { useMeteoGrille, useMeteoPlage } from '../api/queries';
import type { FenetreMeteo, MeteoGrille } from '../types/api';
import { useMeteoStore } from './store';

export const HEURE_MS = 3_600_000;

export interface Bornes {
  debut: number;
  fin: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Heure locale ISO sans fuseau, comme les instants du backend. */
export function isoLocal(ms: number): string {
  const d = new Date(ms);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:00`
  );
}

/** Fenêtre chargée pour l'heure `ms` : de la veille 0 h au lendemain 23 h. */
export function fenetreAutour(ms: number): FenetreMeteo {
  const d = new Date(ms);
  const debut = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime();
  const fin = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 23).getTime();
  return { debut: isoLocal(debut), fin: isoLocal(fin) };
}

/** Position de l'heure `ms` dans la grille (indice éventuellement fractionnaire), bornée. */
export function indiceDe(g: MeteoGrille, ms: number): number {
  const temps = g.instants.map((iso) => new Date(iso).getTime());
  const n = temps.length;
  const premier = temps[0];
  const dernier = temps[n - 1];
  if (premier === undefined || dernier === undefined || ms <= premier) return 0;
  if (ms >= dernier) return n - 1;
  // Dernier instant atteint, puis fraction jusqu'au suivant.
  let k = 0;
  while ((temps[k + 1] ?? Infinity) <= ms) k++;
  const a = temps[k] ?? ms;
  const b = temps[k + 1] ?? a;
  return k + (b > a ? (ms - a) / (b - a) : 0);
}

export function clampHeure(ms: number, b: Bornes): number {
  return Math.min(b.fin, Math.max(b.debut, ms));
}

/** Heure ronde courante. */
export function heureCourante(maintenant: Date = new Date()): number {
  const d = new Date(maintenant);
  d.setMinutes(0, 0, 0);
  return d.getTime();
}

/**
 * Heure du scénario qui correspond à l'heure du jour `heureDuJour` : la première à partir du
 * début du scénario (le scénario dure moins de 24 h). Hors du scénario, l'heure est ramenée à
 * ses bornes par `useMeteo`.
 */
export function heureScenario(debut: number, heureDuJour: number): number {
  const jour = new Date(debut);
  jour.setHours(heureDuJour, 0, 0, 0);
  const candidate = jour.getTime();
  return candidate < debut ? candidate + 24 * HEURE_MS : candidate;
}

export function useMeteo() {
  const actif = useMeteoStore((s) => s.actif);
  const source = useMeteoStore((s) => s.source);
  const heureChoisie = useMeteoStore((s) => s.heure);
  const prevision = source === 'prevision';
  const plage = useMeteoPlage(actif && prevision);

  const p = plage.data;
  const bornesPrevision: Bornes | null =
    p?.debut && p.fin
      ? { debut: new Date(p.debut).getTime(), fin: new Date(p.fin).getTime() }
      : null;
  // Prévision : l'heure consultée choisit la fenêtre chargée ; scénario : tout d'un coup.
  const heurePrevision = bornesPrevision
    ? clampHeure(heureChoisie ?? heureCourante(), bornesPrevision)
    : null;
  const fenetre = heurePrevision === null ? null : fenetreAutour(heurePrevision);
  const grille = useMeteoGrille(
    source,
    actif && (!prevision || fenetre !== null),
    prevision ? fenetre : null,
  );

  const g = grille.data;
  const instants = g?.instants ?? [];
  const premier = instants[0];
  const dernier = instants[instants.length - 1];
  const bornes: Bornes | null = prevision
    ? bornesPrevision
    : premier !== undefined && dernier !== undefined
      ? { debut: new Date(premier).getTime(), fin: new Date(dernier).getTime() }
      : null;
  const heure = bornes ? clampHeure(heureChoisie ?? heureCourante(), bornes) : null;
  const t = g && instants.length > 0 && heure !== null ? indiceDe(g, heure) : null;
  return { actif, source, grille, plage, bornes, heure, t };
}
