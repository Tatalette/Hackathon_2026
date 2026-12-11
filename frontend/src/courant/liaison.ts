/**
 * Commande « relier » du chat : choix des deux postes du réseau simulé à relier.
 *
 * Postes reconnus dans la question, dans l'ordre où ils sont cités : nom d'un poste (« Corte »,
 * « Nouveau poste 3 »), « poste 3 » (poste ajouté numéro 3), ou une commune (le poste le plus
 * proche de la commune).
 * - « … le plus proche » : le poste cité (à défaut le dernier ajouté) est relié au poste le plus
 *   proche auquel il n'est pas encore relié ;
 * - deux postes cités : ils sont reliés entre eux ;
 * - un seul : il est relié au dernier poste ajouté.
 */
import { type SimNetwork, type SimPoste, sontRelies } from '../simulation/model';
import { COMMUNES_CORSE } from '../utils/placeNames';
import { normaliser } from './moteur/detection';

export type ChoixLiaison = { a: SimPoste; b: SimPoste } | { erreur: string };

const PLUS_PROCHE = / (plus proche|plus pres|voisin\w*) /;

/** Distance au carré (un degré de longitude vaut ~0,74 degré de latitude en Corse). */
const distance2 = (p: SimPoste, lon: number, lat: number) =>
  (p.lon - lon) ** 2 * 0.55 + (p.lat - lat) ** 2;

const plusProcheDe = (sim: SimNetwork, lon: number, lat: number, exclus: Set<string>) =>
  sim.postes
    .filter((p) => !exclus.has(p.id))
    .reduce<SimPoste | null>(
      (m, p) => (m === null || distance2(p, lon, lat) < distance2(m, lon, lat) ? p : m),
      null,
    );

/** Dernier poste ajouté en simulation (à défaut, le dernier du réseau). */
function dernierAjoute(sim: SimNetwork): SimPoste | null {
  const ajoutes = sim.postes.filter((p) => p.id.startsWith('Sim'));
  return ajoutes[ajoutes.length - 1] ?? sim.postes[sim.postes.length - 1] ?? null;
}

/** Postes cités dans la question (normalisée), dans l'ordre d'apparition, sans doublon. */
function postesCites(sim: SimNetwork, q: string): SimPoste[] {
  const trouves: { position: number; poste: SimPoste }[] = [];
  const ajouter = (position: number, poste: SimPoste | null | undefined) => {
    if (poste && position >= 0) trouves.push({ position, poste });
  };
  // Noms des postes, les plus longs d'abord (« nouveau poste 3 » avant « poste 3 »).
  const parNom = [...sim.postes].sort((x, y) => y.name.length - x.name.length);
  const couvert: [number, number][] = [];
  for (const p of parNom) {
    const nom = normaliser(p.name);
    const i = q.indexOf(nom);
    if (i < 0 || couvert.some(([d, f]) => i < f && i + nom.length > d)) continue;
    couvert.push([i, i + nom.length]);
    ajouter(i, p);
  }
  // « poste 3 » : poste ajouté dont le nom se termine par « poste 3 ».
  for (const m of q.matchAll(/ poste (\d+) /g)) {
    if (couvert.some(([d, f]) => m.index < f && m.index + m[0].length > d)) continue;
    ajouter(
      m.index,
      sim.postes.find((p) => normaliser(p.name).endsWith(` poste ${m[1]} `)),
    );
  }
  // Commune sans poste à son nom : le poste le plus proche de la commune.
  for (const c of COMMUNES_CORSE) {
    const nom = normaliser(c.name);
    const i = q.indexOf(nom);
    if (i < 0 || couvert.some(([d, f]) => i < f && i + nom.length > d)) continue;
    ajouter(i, plusProcheDe(sim, c.lon, c.lat, new Set()));
  }
  const vus = new Set<string>();
  return trouves
    .sort((x, y) => x.position - y.position)
    .map((t) => t.poste)
    .filter((p) => !vus.has(p.id) && vus.add(p.id));
}

export function choisirLiaison(sim: SimNetwork, question: string): ChoixLiaison {
  const q = normaliser(question);
  const cites = postesCites(sim, q);
  if (PLUS_PROCHE.test(q)) {
    const a = cites[0] ?? dernierAjoute(sim);
    if (!a) return { erreur: 'Aucun poste à relier.' };
    const relies = new Set(
      sim.postes.filter((p) => p.id === a.id || sontRelies(sim, a.id, p.id)).map((p) => p.id),
    );
    const b = plusProcheDe(sim, a.lon, a.lat, relies);
    return b ? { a, b } : { erreur: `${a.name} est déjà relié à tous les postes.` };
  }
  const [premier, second] = cites;
  if (premier && second) return { a: premier, b: second };
  const dernier = dernierAjoute(sim);
  if (premier && dernier && dernier.id !== premier.id) return { a: dernier, b: premier };
  return {
    erreur:
      'Je n’ai pas compris quels postes relier. Exemples : « relie le poste 3 au poste le plus ' +
      'proche », « relie le poste 3 à Corte ». Sur la carte : survolez un poste et appuyez sur L, ' +
      'puis sur le second poste et à nouveau L.',
  };
}
