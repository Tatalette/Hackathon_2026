/**
 * Conversation avec Courant (Zustand). Chaque réponse porte une action sur la carte principale ;
 * la dernière est appliquée dès qu'elle arrive, et on peut réafficher une réponse plus ancienne.
 */
import { create } from 'zustand';
import { useSimulationStore } from '../simulation/store';
import { useUiStore } from '../store/uiStore';
import { type ContexteCarte, type ReponseCourant, repondre } from './moteur';

export type Statut = 'en-cours' | 'pret' | 'arrete' | 'erreur';

export interface Echange {
  id: number;
  question: string;
  statut: Statut;
  reponse: ReponseCourant | null;
}

/** Durée minimale de l'état « Courant met à jour la carte… », pour qu'on le voie passer. */
const DUREE_MIN_MS = 450;

export const moinsDeMouvement = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

interface CourantState {
  echanges: Echange[];
  /** Échange dont l'action est affichée sur la carte ; `null` : carte dans son état normal. */
  actif: number | null;
  envoyer: (question: string, ctx: ContexteCarte) => void;
  arreter: () => void;
  afficher: (id: number) => void;
  /** Efface le filtre du chat : tout le réseau, couleur par état, vue de départ. */
  revenirEtat: () => void;
  /** Comme `revenirEtat`, sans toucher à la vue (la carte reste où elle est). */
  effacerFiltre: () => void;
  effacer: () => void;
}

let compteur = 0;
let controleur: AbortController | null = null;

function appliquer(reponse: ReponseCourant): boolean {
  if (!reponse.carte) return false;
  const ui = useUiStore.getState();
  ui.setColorMode(reponse.carte.couleurs);
  ui.setHighlighted(reponse.carte.surbrillance);
  ui.setFiltre(reponse.carte.filtre);
  ui.selectLigne(null);
  if (reponse.carte.cadrage) ui.focusOn(reponse.carte.cadrage);
  return true;
}

export const useCourant = create<CourantState>()((set, get) => ({
  echanges: [],
  actif: null,

  envoyer: (question, ctx) => {
    const texte = question.trim();
    if (!texte || controleur) return;
    const id = ++compteur;
    controleur = new AbortController();
    const signal = controleur.signal;
    set((s) => ({
      echanges: [...s.echanges, { id, question: texte, statut: 'en-cours', reponse: null }],
    }));

    const attente = new Promise((r) => setTimeout(r, moinsDeMouvement() ? 0 : DUREE_MIN_MS));
    Promise.all([repondre(texte, ctx, signal), attente])
      .then(([reponse]) => {
        if (signal.aborted) return;
        // Commande de simulation : le réseau change, un filtre d'une réponse précédente (ses
        // identifiants de lignes) masquerait le réseau modifié.
        if (reponse.intention === 'simulation') get().effacerFiltre();
        const applique = appliquer(reponse);
        set((s) => ({
          echanges: s.echanges.map((e) => (e.id === id ? { ...e, statut: 'pret', reponse } : e)),
          actif: applique ? id : s.actif,
        }));
      })
      .catch((erreur: unknown) => {
        if (signal.aborted) return;
        console.error('Courant : la réponse a échoué.', erreur);
        set((s) => ({
          echanges: s.echanges.map((e) => (e.id === id ? { ...e, statut: 'erreur' } : e)),
        }));
      })
      .finally(() => {
        if (controleur?.signal === signal) controleur = null;
      });
  },

  arreter: () => {
    controleur?.abort();
    controleur = null;
    set((s) => ({
      echanges: s.echanges.map((e) => (e.statut === 'en-cours' ? { ...e, statut: 'arrete' } : e)),
    }));
  },

  afficher: (id) => {
    const echange = get().echanges.find((e) => e.id === id);
    if (echange?.reponse && appliquer(echange.reponse)) set({ actif: id });
  },

  revenirEtat: () => {
    get().effacerFiltre();
    useUiStore.getState().revenirVueInitiale();
  },

  effacerFiltre: () => {
    const ui = useUiStore.getState();
    ui.setColorMode('etat');
    ui.setHighlighted([]);
    ui.setFiltre(null);
    ui.selectLigne(null);
    set({ actif: null });
  },

  effacer: () => {
    get().arreter();
    if (get().actif !== null) get().revenirEtat();
    set({ echanges: [] });
  },
}));

// Entrée ou sortie du mode simulation : le réseau affiché change, le filtre du chat (fait sur
// l'autre réseau) est effacé pour ne masquer aucune ligne.
useSimulationStore.subscribe((etat, avant) => {
  if (etat.active !== avant.active && useCourant.getState().actif !== null) {
    useCourant.getState().effacerFiltre();
  }
});
