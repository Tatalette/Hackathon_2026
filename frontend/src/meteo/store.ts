/**
 * État d'interface de la météo : affichage (bouton Météo de la carte), source des données et heure
 * consultée (par défaut l'heure courante).
 * La météo a sa propre échelle de temps (de m-3 à j+5 pour Open-Meteo, ou les heures du scénario
 * d'orage), indépendante de la timeline du réseau.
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
  /** Heure consultée (ms, éventuellement entre deux heures) ; `null` : heure courante. */
  heure: number | null;
  setHeure: (heure: number | null) => void;
}

export const useMeteoStore = create<MeteoState>()(
  persist(
    (set) => ({
      actif: false,
      setActif: (actif) => set({ actif }),
      source: 'prevision',
      // Autre source, autres heures : on repart de l'heure courante.
      setSource: (source) => set({ source, heure: null }),
      heure: null,
      setHeure: (heure) => set({ heure }),
    }),
    {
      name: 'htb-corse-meteo',
      // Seul l'affichage est conservé (bouton Météo) : la source repart sur la prévision.
      version: 2,
      partialize: (s) => ({ actif: s.actif }),
      migrate: (ancien) => ({ actif: Boolean((ancien as { actif?: boolean } | null)?.actif) }),
    },
  ),
);
