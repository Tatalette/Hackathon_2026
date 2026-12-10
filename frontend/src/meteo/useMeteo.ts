/**
 * Grille météo de la source choisie et heure affichée, partagées par le panneau et la carte.
 */
import { useMeteoGrille } from '../api/queries';
import { indiceMaintenant } from './grille';
import { useMeteoStore } from './store';

export function useMeteo() {
  const actif = useMeteoStore((s) => s.actif);
  const source = useMeteoStore((s) => s.source);
  const indice = useMeteoStore((s) => s.indice);
  const grille = useMeteoGrille(source, actif);
  const g = grille.data;
  // Sans choix explicite, l'heure courante (ou la première heure du scénario).
  const t =
    g && g.instants.length > 0
      ? Math.min(g.instants.length - 1, Math.max(0, indice ?? indiceMaintenant(g)))
      : null;
  return { actif, source, grille, t };
}
