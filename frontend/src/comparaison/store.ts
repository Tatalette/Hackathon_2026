/**
 * États de comparaison (cases 1, 2, 3… de l'en-tête). Chaque état mémorise sa propre date-heure :
 * une case cliquée devient l'état actif ; tant qu'il est actif, la date choisie dans la timeline
 * est enregistrée dans cet état seulement. Revenir sur une case remet la timeline à sa date.
 * Les états sont gardés au rechargement de la page.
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

export const nomEtat = (numero: number) => `État ${numero}`;

/** Les états qui ont une date (les seuls comparables). */
export const etatsDates = (etats: EtatComparaison[]): EtatDate[] =>
  etats.flatMap((e) => (e.datetime ? [{ numero: e.numero, datetime: e.datetime }] : []));

/** Nombre d'états au départ. */
export const ETATS_INITIAUX = 2;

interface ComparaisonState {
  etats: EtatComparaison[];
  /** Numéro de l'état actif ; `null` : la timeline n'enregistre dans aucun état. */
  actif: number | null;
  /** Vrai pendant un export d'images : la timeline change sans toucher aux états. */
  suspendu: boolean;
  ajouter: () => void;
  /**
   * Active l'état `numero` (ou le désactive s'il l'était) ; un état sans date prend `courante`.
   * Renvoie la date à afficher dans la timeline (`null` : ne rien changer).
   */
  activer: (numero: number, courante: IsoDateTime | null) => IsoDateTime | null;
  /** Date choisie dans la timeline : enregistrée dans l'état actif seulement. */
  enregistrer: (datetime: IsoDateTime) => void;
  suspendre: (suspendu: boolean) => void;
}

const initiaux = (): EtatComparaison[] =>
  Array.from({ length: ETATS_INITIAUX }, (_, i) => ({ numero: i + 1, datetime: null }));

export const useComparaisonStore = create<ComparaisonState>()(
  persist(
    (set, get) => ({
      etats: initiaux(),
      actif: null,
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
      enregistrer: (datetime) => {
        const { actif, suspendu, etats } = get();
        if (actif === null || suspendu) return;
        if (etats.find((e) => e.numero === actif)?.datetime === datetime) return;
        set({ etats: etats.map((e) => (e.numero === actif ? { ...e, datetime } : e)) });
      },
      suspendre: (suspendu) => set({ suspendu }),
    }),
    {
      name: 'htb-corse-comparaison',
      version: 1,
      partialize: (s) => ({ etats: s.etats, actif: s.actif }),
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
