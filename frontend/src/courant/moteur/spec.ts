/**
 * Contrat du moteur Courant. Une question produit une **réponse** : du texte pour le panneau
 * de conversation, et une **action sur la carte principale** (couleur des lignes, lignes mises
 * en avant, cadrage). Courant ne dessine pas de nouvelle carte : il pilote celle qui existe.
 *
 * Les chiffres viennent toujours des données (réseau, état, prévision), jamais d'un modèle.
 */
import type { ColorMode } from '../../map/colorModes';

/** Ce que l'on peut montrer sur la carte. */
export const INTENTIONS = ['reseau', 'vent', 'etat', 'lieu', 'simulation', 'inconnu'] as const;
export type Intention = (typeof INTENTIONS)[number];

export type ActionSimulation =
  | { kind: 'entrer' }
  | { kind: 'quitter' }
  | { kind: 'ajouter_poste'; entre?: [string, string] }
  /** Poste et lignes placés au meilleur coût ; `cible` : commune autour de laquelle chercher. */
  | { kind: 'ajouter_poste_optimal'; cible?: string }
  /** `question` : la demande, où sont cherchés les postes à relier (voir `courant/liaison.ts`). */
  | { kind: 'ajouter_ligne'; question: string }
  | { kind: 'ajouter_groupe' }
  | { kind: 'reinitialiser' };

export type Emprise = [[number, number], [number, number]];

export interface ActionCarte {
  couleurs: ColorMode;
  /** Identifiants des lignes à mettre en avant (halo). */
  surbrillance: string[];
  /** Emprise à cadrer ; `null` : la vue ne bouge pas. */
  cadrage: Emprise | null;
  /** Seuls ces éléments restent sur la carte ; `null` : tout le réseau est affiché. */
  filtre: FiltreCarte | null;
}

/** Lignes et postes gardés sur la carte quand la réponse porte sur une partie du réseau. */
export interface FiltreCarte {
  lignes: string[];
  postes: string[];
}

/** Ligne citée dans la réponse : un clic la sélectionne et la cadre sur la carte. */
export interface ElementListe {
  id: string;
  libelle: string;
  valeur: string;
}

export interface ReponseCourant {
  intention: Intention;
  titre: string;
  /** Une ou deux phrases qui répondent, en langage courant. */
  reponse: string;
  liste?: { titre: string; elements: ElementListe[] };
  /** Questions suivantes proposées. */
  relances: string[];
  /** Ligne de sources affichée sous la réponse. */
  source?: string;
  /** `null` : la question ne change rien à la carte. */
  carte: ActionCarte | null;
  /** Action de simulation à exécuter (entrer, ajouter poste, etc.). */
  actionSimulation?: ActionSimulation;
}

/** Ce que renvoie le moteur LLM (côté serveur) : l'intention et les textes, rien d'autre. */
export interface TexteLlm {
  intention: Intention;
  titre: string;
  reponse: string;
  relances: string[];
  /** Commune citée dans la question, le cas échéant. */
  lieu: string | null;
}

export class ReponseInvalide extends Error {
  constructor(message: string) {
    super(`Réponse du moteur invalide : ${message}`);
    this.name = 'ReponseInvalide';
  }
}

const estTexte = (v: unknown, max = 400): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/**
 * Valide la réponse du serveur LLM. Seuls l'intention, les textes et le lieu sont acceptés :
 * la liste, la légende et l'action sur la carte sont recalculées à partir des données.
 * @throws ReponseInvalide
 */
export function validerTexteLlm(brut: unknown): TexteLlm {
  if (typeof brut !== 'object' || brut === null) throw new ReponseInvalide('objet attendu');
  const o = brut as Record<string, unknown>;

  if (!INTENTIONS.includes(o.intention as Intention))
    throw new ReponseInvalide('intention inconnue');
  if (!estTexte(o.titre, 120)) throw new ReponseInvalide('« titre » manquant ou trop long');
  if (!estTexte(o.reponse)) throw new ReponseInvalide('« reponse » manquante ou trop longue');
  if (
    !Array.isArray(o.relances) ||
    o.relances.length > 4 ||
    !o.relances.every((r) => estTexte(r, 120))
  ) {
    throw new ReponseInvalide('« relances » doit être une liste de 0 à 4 textes courts');
  }
  if (o.lieu !== undefined && o.lieu !== null && !estTexte(o.lieu, 80)) {
    throw new ReponseInvalide('« lieu » invalide');
  }

  return {
    intention: o.intention as Intention,
    titre: o.titre,
    reponse: o.reponse,
    relances: o.relances as string[],
    lieu: (o.lieu as string | null | undefined) ?? null,
  };
}
