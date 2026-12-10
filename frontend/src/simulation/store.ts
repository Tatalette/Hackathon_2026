/**
 * État du mode simulation : réseau modifié localement, outil en cours (déplacer, relier) et
 * menu contextuel ouvert. Le réseau est enregistré dans la base de simulation (voir persistance.ts).
 */
import { create } from 'zustand';
import { type SimNetwork, type SimPoste, nouvelIdPoste, sontRelies } from './model';

export type SimOutil =
  | { kind: 'aucun' }
  /** Le poste suit la souris jusqu'au clic ; Échap le remet à `depuis`. */
  | { kind: 'deplacer'; id: string; depuis: [number, number] }
  /** Clic sur un autre poste pour créer la ligne ; Échap annule. */
  | { kind: 'relier'; depuis: string };

export type SimCible =
  | { kind: 'carte'; lngLat: [number, number] }
  | { kind: 'poste'; id: string; renommer?: boolean }
  | { kind: 'ligne'; id: string };

export interface SimMenu {
  /** Position du clic droit, en coordonnées de la fenêtre. */
  x: number;
  y: number;
  cible: SimCible;
}

interface SimulationState {
  active: boolean;
  /** Réseau simulé ; `null` tant qu'on n'est jamais entré en simulation. */
  reseau: SimNetwork | null;
  outil: SimOutil;
  menu: SimMenu | null;
  /** Position de la souris sur la carte (aperçu de la ligne en cours de tracé). */
  curseur: [number, number] | null;

  entrer: (initial: () => SimNetwork) => void;
  quitter: () => void;
  reinitialiser: (initial: SimNetwork) => void;
  setOutil: (outil: SimOutil) => void;
  ouvrirMenu: (menu: SimMenu) => void;
  fermerMenu: () => void;
  setCurseur: (lngLat: [number, number] | null) => void;

  ajouterPoste: (lngLat: [number, number]) => string;
  renommerPoste: (id: string, name: string) => void;
  deplacerPoste: (id: string, lngLat: [number, number]) => void;
  basculerSource: (id: string) => void;
  supprimerPoste: (id: string) => void;
  ajouterLigne: (a: string, b: string) => boolean;
  supprimerLigne: (id: string) => void;
  forcerLigne: (id: string, horsService: boolean | null) => void;
}

const AUCUN: SimOutil = { kind: 'aucun' };

export const useSimulationStore = create<SimulationState>()((set, get) => {
  /** Applique une modification au réseau simulé (sans effet hors simulation). */
  const modifier = (f: (r: SimNetwork) => SimNetwork) =>
    set((s) => (s.reseau ? { reseau: f(s.reseau) } : {}));
  const majPoste = (id: string, patch: Partial<SimPoste>) =>
    modifier((r) => ({
      ...r,
      postes: r.postes.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));

  return {
    active: false,
    reseau: null,
    outil: AUCUN,
    menu: null,
    curseur: null,

    // On reprend les modifications précédentes si on revient en simulation.
    entrer: (initial) => set((s) => ({ active: true, reseau: s.reseau ?? initial() })),
    quitter: () => set({ active: false, outil: AUCUN, menu: null, curseur: null }),
    reinitialiser: (initial) => set({ reseau: initial, outil: AUCUN, menu: null }),
    setOutil: (outil) => set({ outil, menu: null }),
    ouvrirMenu: (menu) => set({ menu }),
    fermerMenu: () => set({ menu: null }),
    setCurseur: (curseur) => set({ curseur }),

    ajouterPoste: ([lon, lat]) => {
      const reseau = get().reseau;
      if (!reseau) return '';
      const id = nouvelIdPoste(reseau);
      const numero = reseau.postes.filter((p) => p.id.startsWith('Sim')).length + 1;
      modifier((r) => ({
        ...r,
        postes: [...r.postes, { id, name: `Nouveau poste ${numero}`, lon, lat, is_source: false }],
      }));
      return id;
    },
    renommerPoste: (id, name) => majPoste(id, { name: name.trim() || id }),
    deplacerPoste: (id, [lon, lat]) => majPoste(id, { lon, lat }),
    basculerSource: (id) =>
      modifier((r) => ({
        ...r,
        postes: r.postes.map((p) => (p.id === id ? { ...p, is_source: !p.is_source } : p)),
      })),
    supprimerPoste: (id) =>
      modifier((r) => ({
        postes: r.postes.filter((p) => p.id !== id),
        lignes: r.lignes.filter((l) => l.posteA !== id && l.posteB !== id),
      })),
    ajouterLigne: (a, b) => {
      const reseau = get().reseau;
      if (!reseau || a === b || sontRelies(reseau, a, b)) return false;
      modifier((r) => ({
        ...r,
        lignes: [
          ...r.lignes,
          { id: `${a}-${b}`, posteA: a, posteB: b, horsService: null, origine: null },
        ],
      }));
      return true;
    },
    supprimerLigne: (id) =>
      modifier((r) => ({ ...r, lignes: r.lignes.filter((l) => l.id !== id) })),
    forcerLigne: (id, horsService) =>
      modifier((r) => ({
        ...r,
        lignes: r.lignes.map((l) => (l.id === id ? { ...l, horsService } : l)),
      })),
  };
});
