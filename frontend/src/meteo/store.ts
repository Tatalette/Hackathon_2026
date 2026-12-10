/**
 * État d'interface de la météo : affichage, source des données et heure consultée.
 * La météo a sa propre échelle de temps (les 72 h de prévision, ou le scénario d'orage),
 * indépendante de la timeline du réseau (historique 2025, prévision 2027).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SourceMeteo } from '../types/api';

interface MeteoState {
  /** Couches météo affichées sur la carte. */
  actif: boolean;
  setActif: (actif: boolean) => void;
  /** Prévision Open-Meteo, ou scénario d'orage fictif (démonstration). */
  source: SourceMeteo;
  setSource: (source: SourceMeteo) => void;
  /** Indice de l'heure dans la grille ; `null` : heure courante (posée au chargement). */
  indice: number | null;
  setIndice: (indice: number | null) => void;
  /** Défilement automatique des heures. */
  lecture: boolean;
  setLecture: (lecture: boolean) => void;
}

export const useMeteoStore = create<MeteoState>()(
  persist(
    (set) => ({
      actif: false,
      setActif: (actif) => set({ actif, lecture: false }),
      source: 'prevision',
      // Autre source, autres heures : on repart de l'heure courante.
      setSource: (source) => set({ source, indice: null, lecture: false }),
      indice: null,
      setIndice: (indice) => set({ indice }),
      lecture: false,
      setLecture: (lecture) => set({ lecture }),
    }),
    {
      name: 'htb-corse-meteo',
      version: 1,
      partialize: (s) => ({ actif: s.actif, source: s.source }),
    },
  ),
);
