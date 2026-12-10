/**
 * Détection par mots-clés : de quoi parle la question, et autour de quelle commune.
 * Fonctions pures, testées.
 */
import { COMMUNES_CORSE, type Commune } from '../../utils/placeNames';
import type { Intention } from './spec';

/** Minuscules, sans accents ; apostrophes, tirets et ponctuation remplacés par des espaces. */
export function normaliser(texte: string): string {
  return ` ${texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/** Mots-clés par intention, dans l'ordre de priorité (le premier trouvé l'emporte). */
const MOTS_CLES: [Exclude<Intention, 'lieu' | 'inconnu'>, RegExp][] = [
  ['vent', / (vent|vents|venteu\w*|rafale\w*|tempete\w*|bourrasque\w*|meteo|coup de vent) /],
  [
    'etat',
    / (hors service|consign\w*|indispo\w*|panne\w*|coupe\w*|coupure\w*|travaux|maintenance|incident\w*|etat|disponible\w*|en service|arret\w*) /,
  ],
  [
    'reseau',
    / (reseau|reseaux|ligne|lignes|tension|tensions|htb|kv|sacoi|sarco|cable\w*|interconnexion\w*|liaison\w*|sardaigne|italie|poste|postes) /,
  ],
];

/** Commune citée dans la question (nom complet, mot entier), la plus longue l'emportant. */
export function trouverCommune(
  question: string,
  communes: readonly Commune[] = COMMUNES_CORSE,
): Commune | null {
  const q = normaliser(question);
  let meilleure: Commune | null = null;
  let longueur = 0;
  for (const c of communes) {
    const nom = normaliser(c.name);
    // « L'Île-Rousse » doit aussi se reconnaître dans « à Île-Rousse ».
    const formes = [nom, nom.replace(/^ l /, ' ')];
    for (const forme of formes) {
      if (forme.trim().length > longueur && q.includes(forme)) {
        meilleure = c;
        longueur = forme.trim().length;
      }
    }
  }
  return meilleure;
}

export interface Detection {
  intention: Intention;
  commune: Commune | null;
}

/**
 * Vent et état priment (« les lignes hors service autour de Corte » parle d'état) ; une commune
 * seule donne l'intention « lieu » ; sinon le réseau ; sinon « inconnu ».
 */
export function detecter(question: string): Detection {
  const q = normaliser(question);
  const commune = trouverCommune(question);
  const trouvee = MOTS_CLES.find(([, motif]) => motif.test(q))?.[0];
  if (trouvee === 'vent' || trouvee === 'etat') return { intention: trouvee, commune };
  if (commune) return { intention: 'lieu', commune };
  return { intention: trouvee ?? 'inconnu', commune: null };
}
