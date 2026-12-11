/**
 * Détection par mots-clés : de quoi parle la question, et autour de quelle commune.
 * Fonctions pures, testées.
 */
import { COMMUNES_CORSE, type Commune } from '../../utils/placeNames';
import type { ActionSimulation, Intention } from './spec';

/** Minuscules, sans accents ; apostrophes, tirets et ponctuation remplaces par des espaces. */
export function normaliser(texte: string): string {
  return ` ${texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/** Distance de Levenshtein entre deux chaines. */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? (prev[j - 1] ?? 0)
        : 1 + Math.min(prev[j - 1] ?? 0, prev[j] ?? 0, curr[j - 1] ?? 0);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n] ?? n;
}

/** Tolerance max de fautes selon la longueur du mot. */
function toleranceMax(longueur: number): number {
  if (longueur <= 3) return 0;
  if (longueur <= 5) return 1;
  return 2;
}

/**
 * Cherche le nom de commune dans la question avec tolerance aux fautes.
 * Decoupe la question en fenetres de mots et compare chacune au nom normalise.
 * Gere aussi les mots colles (ponteleccia -> ponte leccia).
 */
function correspondFlou(question: string, nomCommune: string): boolean {
  const q = question.trim();
  const nom = nomCommune.trim();
  if (q.includes(nom)) return true;

  const nomSansEspaces = nom.replace(/\s+/g, '');
  const motsCom = nom.split(/\s+/);
  // « Corse » n'est pas une faute de frappe de « Corte ».
  const motsQ = q.split(/\s+/).filter((mot) => mot !== 'corse');

  if (motsCom.length === 1) {
    for (const mot of motsQ) {
      if (mot.length >= 3 && levenshtein(mot, nom) <= toleranceMax(nom.length)) return true;
    }
    return false;
  }

  for (let i = 0; i <= motsQ.length - motsCom.length; i++) {
    const proches = motsCom.every(
      (mot, j) => levenshtein(motsQ[i + j] ?? '', mot) <= toleranceMax(mot.length),
    );
    if (proches) return true;
  }

  for (const mot of motsQ) {
    if (mot.length >= nomSansEspaces.length - 2 && levenshtein(mot, nomSansEspaces) <= toleranceMax(nomSansEspaces.length)) return true;
  }

  return false;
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

/** Commune citee dans la question (nom complet, mot entier), la plus longue l'emportant. */
export function trouverCommune(
  question: string,
  communes: readonly Commune[] = COMMUNES_CORSE,
): Commune | null {
  const q = normaliser(question);
  let meilleure: Commune | null = null;
  let longueur = 0;
  for (const c of communes) {
    const nom = normaliser(c.name);
    const formes = [nom, nom.replace(/^ l /, ' ')];
    for (const forme of formes) {
      const len = forme.trim().length;
      if (len > longueur && correspondFlou(q, forme)) {
        meilleure = c;
        longueur = len;
      }
    }
  }
  return meilleure;
}

/** Trouve toutes les communes citees dans la question, triees par longueur decroissante. */
export function trouverCommunes(
  question: string,
  communes: readonly Commune[] = COMMUNES_CORSE,
): Commune[] {
  const q = normaliser(question);
  const trouvees: { commune: Commune; longueur: number }[] = [];
  for (const c of communes) {
    const nom = normaliser(c.name);
    const formes = [nom, nom.replace(/^ l /, ' ')];
    for (const forme of formes) {
      const len = forme.trim().length;
      if (len > 0 && correspondFlou(q, forme)) {
        if (!trouvees.some((t) => t.commune.name === c.name)) {
          trouvees.push({ commune: c, longueur: len });
        }
        break;
      }
    }
  }
  trouvees.sort((a, b) => b.longueur - a.longueur);
  return trouvees.map((t) => t.commune);
}

const SIM_QUITTER = / (quit\w*|sort\w*|desactiv\w*|arret\w*|ferme\w*|stop\w*) .{0,20}(simul\w*) /;
const SIM_ENTRER = / (simul\w*|mode simul\w*|lance\w* .{0,10}simul\w*|activ\w* .{0,10}simul\w*|met\w* .{0,20}simul\w*|passe\w* .{0,10}simul\w*) /;
const SIM_POSTE_ENTRE = / (r?ajout\w*|cre\w*|place\w*|met\w*|nouveau\w*|constru\w*) .{0,30}(poste\w*|pylon\w*|sous.station\w*|noeud\w*|transfo\w*) .{0,10}entre /;
const SIM_AJOUTER_POSTE = / (r?ajout\w*|cre\w*|place\w*|met\w*|nouveau\w*|constru\w*) .{0,30}(poste\w*|pylon\w*|sous.station\w*|noeud\w*|transfo\w*) /;
/** « …à l'endroit optimal », « …au meilleur coût », « …le moins cher » */
const OPTIMAL =
  / (optim\w*|ideal\w*|meilleur\w*|moins cher\w*|pas cher\w*|cout\w*|rentab\w*|econom\w*|budget\w*) /;
/** Sans verbe d'ajout : « le meilleur endroit pour un poste ». */
const ENDROIT_POSTE = / (optim\w*|ideal\w*|meilleur\w*) .{0,60}(poste|postes|sous.station\w*) /;
const SIM_AJOUTER_GROUPE = / (r?ajout\w*|cre\w*|place\w*|met\w*|genere\w*) .{0,30}(group\w*|generateur\w*|electrog\w*|secours\w*|diesel\w*) /;
const SIM_AJOUTER_LIGNE = / (r?ajout\w*|cre\w*|trace\w*|reli\w*|connect\w*|constru\w*|lie[rsz]?) .{0,30}(ligne\w*|cable\w*|liaison\w*|lien\w*|poste\w*) /;
const SIM_RELIER = / (reli\w*|connect\w*|lie[rsz]?|rattach\w*|branch\w*) .{0,40}(a |au |aux |vers |poste|corte|ajaccio|bastia|calvi|porto|boni\w*|propri\w*|sart\w*|ghiso\w*|ile.rousse) /;
const SIM_REINITIALISER = / (reinitiali\w*|reset\w*|recommenc\w*|efface\w*|vide\w*) .{0,20}(simul\w*) /;

export function detecterSimulation(question: string): ActionSimulation | null {
  const q = normaliser(question);
  if (SIM_QUITTER.test(q)) return { kind: 'quitter' };
  if (SIM_REINITIALISER.test(q)) return { kind: 'reinitialiser' };
  if (SIM_POSTE_ENTRE.test(q)) {
    const [a, b] = trouverCommunes(question);
    if (a && b) return { kind: 'ajouter_poste', entre: [a.name, b.name] };
  }
  if (ENDROIT_POSTE.test(q) || (SIM_AJOUTER_POSTE.test(q) && OPTIMAL.test(q))) {
    return { kind: 'ajouter_poste_optimal', cible: trouverCommune(question)?.name };
  }
  if (SIM_POSTE_ENTRE.test(q)) return { kind: 'ajouter_poste' };
  if (SIM_AJOUTER_POSTE.test(q)) return { kind: 'ajouter_poste' };
  if (SIM_AJOUTER_GROUPE.test(q)) return { kind: 'ajouter_groupe' };
  if (SIM_RELIER.test(q)) {
    const commune = trouverCommune(question);
    return { kind: 'ajouter_ligne', cible: commune?.name };
  }
  if (SIM_AJOUTER_LIGNE.test(q)) {
    const commune = trouverCommune(question);
    return { kind: 'ajouter_ligne', cible: commune?.name };
  }
  if (SIM_ENTRER.test(q)) return { kind: 'entrer' };
  return null;
}

export interface Detection {
  intention: Intention;
  commune: Commune | null;
  actionSimulation: ActionSimulation | null;
}

/**
 * Vent et état priment (« les lignes hors service autour de Corte » parle d'état) ; une commune
 * seule donne l'intention « lieu » ; sinon le réseau ; sinon « inconnu ».
 * Les commandes de simulation (« ajoute un poste ») donnent l'intention « simulation ».
 */
export function detecter(question: string): Detection {
  const q = normaliser(question);
  const commune = trouverCommune(question);
  const actionSimulation = detecterSimulation(question);
  if (actionSimulation) return { intention: 'simulation', commune, actionSimulation };
  const trouvee = MOTS_CLES.find(([, motif]) => motif.test(q))?.[0];
  if (trouvee === 'vent' || trouvee === 'etat') return { intention: trouvee, commune, actionSimulation: null };
  if (commune) return { intention: 'lieu', commune, actionSimulation: null };
  return { intention: trouvee ?? 'inconnu', commune: null, actionSimulation: null };
}
