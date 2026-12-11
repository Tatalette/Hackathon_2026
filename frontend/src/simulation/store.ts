/**
 * État du mode simulation : réseau modifié, historique (annuler / rétablir), outil en cours
 * (déplacer, relier) et menu contextuel ouvert. Le réseau est enregistré dans la base de
 * simulation (voir persistance.ts).
 */
import { create } from 'zustand';
import type { GroupeElectrogene } from '../types/api';
import {
  type SimNetwork,
  type SimPoste,
  PREFIXE_GROUPE_FICTIF,
  nouvelIdGroupe,
  nouvelIdPoste,
  sontRelies,
} from './model';

export type SimOutil =
  | { kind: 'aucun' }
  /** Le poste suit la souris jusqu'au clic ; Échap le remet à `depuis`. */
  | { kind: 'deplacer'; id: string; depuis: [number, number] }
  /** Le groupe électrogène suit la souris jusqu'au clic ; Échap le remet en place. */
  | { kind: 'deplacerGroupe'; id: string }
  /** Le nouveau poste ou groupe suit la souris ; il n'est créé qu'au clic. Échap annule. */
  | { kind: 'placerPoste' }
  | { kind: 'placerGroupe' }
  /** Clic sur le poste de départ (`depuis` nul), puis sur celui d'arrivée ; Échap annule. */
  | { kind: 'relier'; depuis: string | null };

export type SimCible =
  /** `groupe` : le formulaire s'ouvre sur un groupe électrogène plutôt que sur un poste. */
  | { kind: 'carte'; lngLat: [number, number]; groupe?: boolean; poste?: string }
  | { kind: 'groupe'; id: string; edition?: boolean }
  /** `edition` : le menu s'ouvre directement sur le formulaire (nom, coordonnées). */
  | { kind: 'poste'; id: string; edition?: boolean }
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
  /** Réseaux précédents (le plus récent en dernier) et réseaux annulés (le prochain en premier). */
  passe: SimNetwork[];
  futur: SimNetwork[];
  outil: SimOutil;
  menu: SimMenu | null;
  /** Message bref affiché dans le bandeau (résultat d'une action). */
  notification: string | null;
  /** Poste ou groupe sélectionné d'un clic (la ligne sélectionnée est dans `uiStore`). */
  selection: SimSelection | null;
  selectionner: (selection: SimSelection | null) => void;
  notifier: (message: string | null) => void;

  entrer: (initial: () => SimNetwork) => void;
  quitter: () => void;
  reinitialiser: (initial: SimNetwork) => void;
  setOutil: (outil: SimOutil) => void;
  ouvrirMenu: (menu: SimMenu) => void;
  fermerMenu: () => void;

  annuler: () => void;
  retablir: () => void;
  /**
   * Début d'un geste continu (glisser-déposer, outil Déplacer) : l'état actuel est mémorisé une
   * fois, les modifications du geste se font ensuite sans historique.
   */
  memoriser: () => void;
  /** Geste abandonné (Échap) : retour à l'état mémorisé, sans rien à rétablir. */
  abandonnerGeste: () => void;

  ajouterPoste: (poste: Omit<SimPoste, 'id'>) => string;
  /** Ajoute un poste et ses lignes en une seule étape d'historique ; renvoie son identifiant. */
  ajouterPosteRelie: (poste: Omit<SimPoste, 'id'>, voisins: string[]) => string;
  /** Nom proposé pour le prochain poste créé. */
  nomParDefaut: () => string;
  modifierPoste: (id: string, patch: Partial<Omit<SimPoste, 'id'>>) => void;
  /** `historique` faux pendant un geste continu (voir `memoriser`). */
  deplacerPoste: (id: string, lngLat: [number, number], historique?: boolean) => void;
  basculerSource: (id: string) => void;
  supprimerPoste: (id: string) => void;
  ajouterLigne: (a: string, b: string) => boolean;
  supprimerLigne: (id: string) => void;
  forcerLigne: (id: string, horsService: boolean | null) => void;

  ajouterGroupe: (groupe: Omit<GroupeElectrogene, 'id'>) => string;
  /** Ajoute plusieurs groupes d'un coup ; renvoie leur nombre. */
  ajouterGroupes: (groupes: Omit<GroupeElectrogene, 'id'>[]) => number;
  /** Nom proposé pour le prochain groupe fictif. */
  nomGroupeParDefaut: () => string;
  modifierGroupe: (id: string, patch: Partial<Omit<GroupeElectrogene, 'id'>>) => void;
  supprimerGroupe: (id: string) => void;
  /** `historique` faux pendant un geste continu (voir `memoriser`). */
  deplacerGroupe: (id: string, lngLat: [number, number], historique?: boolean) => void;
}

const AUCUN: SimOutil = { kind: 'aucun' };

export interface SimSelection {
  kind: 'poste' | 'groupe';
  id: string;
}
/** Nombre maximal d'étapes gardées pour « Annuler ». */
const HISTORIQUE_MAX = 100;

export const useSimulationStore = create<SimulationState>()((set, get) => {
  /** Mémorise `reseau` comme étape précédente ; toute nouvelle modification efface le futur. */
  const empiler = (s: SimulationState, reseau: SimNetwork) => ({
    passe: [...s.passe, reseau].slice(-HISTORIQUE_MAX),
    futur: [],
  });
  /** Applique une modification au réseau simulé (sans effet hors simulation). */
  const modifier = (f: (r: SimNetwork) => SimNetwork, historique = true) =>
    set((s) =>
      s.reseau ? { reseau: f(s.reseau), ...(historique ? empiler(s, s.reseau) : {}) } : {},
    );
  const majPoste = (id: string, patch: Partial<SimPoste>, historique = true) =>
    modifier(
      (r) => ({
        ...r,
        postes: r.postes.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }),
      historique,
    );

  return {
    active: false,
    reseau: null,
    passe: [],
    futur: [],
    outil: AUCUN,
    menu: null,
    notification: null,
    notifier: (notification) => set({ notification }),
    selection: null,
    selectionner: (selection) => set({ selection }),

    // On reprend les modifications précédentes si on revient en simulation.
    entrer: (initial) => set((s) => ({ active: true, reseau: s.reseau ?? initial() })),
    quitter: () =>
      set({
        active: false,
        outil: AUCUN,
        menu: null,
        notification: null,
        selection: null,
      }),
    // Réinitialiser s'annule comme une modification.
    reinitialiser: (initial) =>
      set((s) => ({
        reseau: initial,
        outil: AUCUN,
        menu: null,
        selection: null,
        ...(s.reseau ? empiler(s, s.reseau) : {}),
      })),
    setOutil: (outil) => set({ outil, menu: null }),
    ouvrirMenu: (menu) => set({ menu }),
    fermerMenu: () => set({ menu: null }),

    annuler: () =>
      set((s) => {
        const precedent = s.passe.at(-1);
        if (!precedent || !s.reseau) return {};
        return {
          reseau: precedent,
          passe: s.passe.slice(0, -1),
          futur: [s.reseau, ...s.futur],
          outil: AUCUN,
          menu: null,
        };
      }),
    retablir: () =>
      set((s) => {
        const suivant = s.futur[0];
        if (!suivant || !s.reseau) return {};
        return {
          reseau: suivant,
          passe: [...s.passe, s.reseau],
          futur: s.futur.slice(1),
          outil: AUCUN,
          menu: null,
        };
      }),
    memoriser: () => set((s) => (s.reseau ? empiler(s, s.reseau) : {})),
    abandonnerGeste: () =>
      set((s) => {
        const precedent = s.passe.at(-1);
        return precedent ? { reseau: precedent, passe: s.passe.slice(0, -1) } : {};
      }),

    ajouterPoste: (poste) => {
      const reseau = get().reseau;
      if (!reseau) return '';
      const id = nouvelIdPoste(reseau);
      modifier((r) => ({
        ...r,
        postes: [...r.postes, { ...poste, id, name: poste.name.trim() || id }],
      }));
      return id;
    },
    ajouterPosteRelie: (poste, voisins) => {
      const reseau = get().reseau;
      if (!reseau) return '';
      const id = nouvelIdPoste(reseau);
      modifier((r) => ({
        ...r,
        postes: [...r.postes, { ...poste, id, name: poste.name.trim() || id }],
        lignes: [
          ...r.lignes,
          ...voisins.map((v) => ({
            id: `${id}-${v}`,
            posteA: id,
            posteB: v,
            horsService: null,
            origine: null,
          })),
        ],
      }));
      return id;
    },
    nomParDefaut: () => {
      const n = (get().reseau?.postes ?? []).filter((p) => p.id.startsWith('Sim')).length + 1;
      return `Nouveau poste ${n}`;
    },
    modifierPoste: (id, patch) =>
      majPoste(id, patch.name === undefined ? patch : { ...patch, name: patch.name.trim() || id }),
    deplacerPoste: (id, [lon, lat], historique = true) => majPoste(id, { lon, lat }, historique),
    basculerSource: (id) =>
      modifier((r) => ({
        ...r,
        postes: r.postes.map((p) => (p.id === id ? { ...p, is_source: !p.is_source } : p)),
      })),
    // Les lignes et groupes électrogènes du poste partent avec lui.
    supprimerPoste: (id) =>
      modifier((r) => ({
        postes: r.postes.filter((p) => p.id !== id),
        lignes: r.lignes.filter((l) => l.posteA !== id && l.posteB !== id),
        groupes: r.groupes.filter((g) => g.poste_htb_id !== id),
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

    ajouterGroupe: (groupe) => {
      const reseau = get().reseau;
      if (!reseau) return '';
      const id = nouvelIdGroupe(reseau);
      modifier((r) => ({
        ...r,
        groupes: [...r.groupes, { ...groupe, id, nom: groupe.nom.trim() || id }],
      }));
      return id;
    },
    ajouterGroupes: (groupes) => {
      if (groupes.length === 0) return 0;
      modifier((r) => {
        const ajoutes: GroupeElectrogene[] = [];
        for (const g of groupes) {
          const id = nouvelIdGroupe({ ...r, groupes: [...r.groupes, ...ajoutes] });
          ajoutes.push({ ...g, id });
        }
        return { ...r, groupes: [...r.groupes, ...ajoutes] };
      });
      return groupes.length;
    },
    nomGroupeParDefaut: () => {
      const fictifs = (get().reseau?.groupes ?? []).filter((g) =>
        g.id.startsWith(PREFIXE_GROUPE_FICTIF),
      );
      return `Groupe fictif ${fictifs.length + 1}`;
    },
    modifierGroupe: (id, patch) =>
      modifier((r) => ({
        ...r,
        groupes: r.groupes.map((g) =>
          g.id === id ? { ...g, ...patch, nom: (patch.nom ?? g.nom).trim() || id } : g,
        ),
      })),
    deplacerGroupe: (id, [lon, lat], historique = true) =>
      modifier(
        (r) => ({ ...r, groupes: r.groupes.map((g) => (g.id === id ? { ...g, lon, lat } : g)) }),
        historique,
      ),
    supprimerGroupe: (id) =>
      modifier((r) => ({ ...r, groupes: r.groupes.filter((g) => g.id !== id) })),
  };
});
