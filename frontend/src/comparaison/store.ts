/**
 * États de comparaison (cases 1, 2, 3… de l'en-tête). Chaque état mémorise sa propre date-heure :
 * une case cliquée devient l'état actif ; tant qu'il est actif, la date choisie dans la timeline
 * est enregistrée dans cet état seulement. Revenir sur une case remet la timeline à sa date.
 * À la première visite, l'état 1 est actif. Un seul état peut être l'état « simulation » (case
 * violette) : celui qui était actif en entrant en mode simulation. Les états sont gardés au
 * rechargement de la page.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { IsoDateTime } from '../types/api';

export interface EtatComparaison {
  numero: number;
  /** `null` tant que l'état n'a jamais été activé. */
  datetime: IsoDateTime | null;
}

/** État daté : le seul qui puisse être comparé. */
export interface EtatDate {
  numero: number;
  datetime: IsoDateTime;
}

/** Actions demandant une confirmation (sauf si « ne plus demander aujourd'hui » a été coché). */
export type ActionConfirmee = 'supprimer' | 'reinitialiser';

/** Choix « ne plus demander » : valable seulement le jour où il a été fait. */
export interface Confirmation {
  /** Jour du choix (`AAAA-MM-JJ`, heure locale). */
  jour: string;
  skip: boolean;
}

export const nomEtat = (numero: number) => `État ${numero}`;

/** Les états qui ont une date (les seuls comparables). */
export const etatsDates = (etats: EtatComparaison[]): EtatDate[] =>
  etats.flatMap((e) => (e.datetime ? [{ numero: e.numero, datetime: e.datetime }] : []));

/** Jour local au format `AAAA-MM-JJ`. */
export function jourLocal(d: Date = new Date()): string {
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** Nombre d'états au départ (et après réinitialisation). */
export const ETATS_INITIAUX = 2;

interface ComparaisonState {
  etats: EtatComparaison[];
  /** Numéro de l'état actif ; `null` : la timeline n'enregistre dans aucun état. */
  actif: number | null;
  /** Numéro de l'état « simulation » (un seul) ; `null` s'il n'y en a pas. */
  simulation: number | null;
  confirmations: Partial<Record<ActionConfirmee, Confirmation>>;
  /** Vrai pendant un export d'images : la timeline change sans toucher aux états. */
  suspendu: boolean;
  ajouter: () => void;
  /**
   * Active l'état `numero` (ou le désactive s'il l'était) ; un état sans date prend `courante`.
   * Renvoie la date à afficher dans la timeline (`null` : ne rien changer).
   */
  activer: (numero: number, courante: IsoDateTime | null) => IsoDateTime | null;
  /**
   * Date choisie dans la timeline : enregistrée dans l'état actif seulement. `siVide` : seulement
   * si l'état actif n'a pas encore de date (première date posée au chargement).
   */
  enregistrer: (datetime: IsoDateTime, siVide?: boolean) => void;
  /**
   * Supprime l'état actif (il en reste toujours un) ; les suivants sont renumérotés. L'état
   * précédent devient actif : renvoie sa date (`null` s'il n'en a pas).
   */
  supprimer: () => IsoDateTime | null;
  /** Revient aux états 1 et 2 : l'état 1, actif, prend la date `courante`. */
  reinitialiser: (courante: IsoDateTime | null) => void;
  /** L'état `numero` devient l'état simulation (l'ancien redevient normal). */
  lierSimulation: (numero: number | null) => void;
  /** Faut-il demander confirmation de l'action aujourd'hui ? */
  doitConfirmer: (action: ActionConfirmee, aujourdhui?: string) => boolean;
  /** « Ne plus demander aujourd'hui » coché pour l'action. */
  nePlusDemander: (action: ActionConfirmee, aujourdhui?: string) => void;
  suspendre: (suspendu: boolean) => void;
}

const initiaux = (courante: IsoDateTime | null = null): EtatComparaison[] =>
  Array.from({ length: ETATS_INITIAUX }, (_, i) => ({
    numero: i + 1,
    datetime: i === 0 ? courante : null,
  }));

export const useComparaisonStore = create<ComparaisonState>()(
  persist(
    (set, get) => ({
      etats: initiaux(),
      // Première visite : on est sur l'état 1.
      actif: 1,
      simulation: null,
      confirmations: {},
      suspendu: false,
      ajouter: () =>
        set((s) => ({ etats: [...s.etats, { numero: s.etats.length + 1, datetime: null }] })),
      activer: (numero, courante) => {
        const { etats, actif } = get();
        if (actif === numero) {
          set({ actif: null });
          return null;
        }
        const etat = etats.find((e) => e.numero === numero);
        if (!etat) return null;
        const datetime = etat.datetime ?? courante;
        set({
          actif: numero,
          etats: etats.map((e) => (e.numero === numero ? { ...e, datetime } : e)),
        });
        return datetime;
      },
      enregistrer: (datetime, siVide = false) => {
        const { actif, suspendu, etats } = get();
        if (actif === null || suspendu) return;
        const etat = etats.find((e) => e.numero === actif);
        if (!etat || etat.datetime === datetime || (siVide && etat.datetime !== null)) return;
        set({ etats: etats.map((e) => (e.numero === actif ? { ...e, datetime } : e)) });
      },
      supprimer: () => {
        const { etats, actif, simulation } = get();
        if (actif === null || etats.length <= 1) return null;
        const restants = etats
          .filter((e) => e.numero !== actif)
          .map((e, i) => ({ ...e, numero: i + 1 }));
        // Renumérotation : les états après celui supprimé reculent d'un rang.
        const decaler = (n: number) => (n > actif ? n - 1 : n);
        const nouvelActif = Math.max(1, actif - 1);
        set({
          etats: restants,
          actif: nouvelActif,
          simulation: simulation === null || simulation === actif ? null : decaler(simulation),
        });
        return restants[nouvelActif - 1]?.datetime ?? null;
      },
      reinitialiser: (courante) => set({ etats: initiaux(courante), actif: 1, simulation: null }),
      lierSimulation: (numero) => set({ simulation: numero }),
      doitConfirmer: (action, aujourdhui = jourLocal()) => {
        const c = get().confirmations[action];
        return !(c?.skip && c.jour === aujourdhui);
      },
      nePlusDemander: (action, aujourdhui = jourLocal()) =>
        set((s) => ({
          confirmations: { ...s.confirmations, [action]: { jour: aujourdhui, skip: true } },
        })),
      suspendre: (suspendu) => set({ suspendu }),
    }),
    {
      name: 'htb-corse-comparaison',
      version: 2,
      partialize: (s) => ({
        etats: s.etats,
        actif: s.actif,
        simulation: s.simulation,
        confirmations: s.confirmations,
      }),
      // Version 1 : ni état simulation ni choix de confirmation.
      migrate: (persiste, version) => {
        const ancien = (persiste ?? {}) as Partial<ComparaisonState>;
        return {
          etats: ancien.etats ?? initiaux(),
          actif: ancien.actif ?? null,
          simulation: version < 2 ? null : (ancien.simulation ?? null),
          confirmations: version < 2 ? {} : (ancien.confirmations ?? {}),
        };
      },
    },
  ),
);

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

/** « mer. 12/03/2025 14h00 » pour une date-heure ISO naïve. */
export function libelleDate(iso: IsoDateTime): string {
  const [date = '', heure = ''] = iso.split('T');
  const [a, m, j] = date.split('-');
  const jour = JOURS[new Date(`${date}T12:00:00`).getDay()] ?? '';
  return `${jour} ${j}/${m}/${a} ${heure.slice(0, 2)}h${heure.slice(3, 5)}`;
}
