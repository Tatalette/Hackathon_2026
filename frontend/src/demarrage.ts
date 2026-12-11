/**
 * Écran de démarrage (index.html, styles/demarrage.css). Le site se charge derrière lui, pendant
 * que l'utilisateur voit le bouton « Démarrer » : après le clic, il s'ouvre presque aussitôt.
 */

/** Temps de chargement affiché entre le clic et l'ouverture du site. */
const ANIMATION_MS = 500;
/** Durée du fondu de sortie (voir `.demarrage` dans demarrage.css). */
const FONDU_MS = 300;

const calme = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function ecrire(message: string): void {
  const texte = document.querySelector('#demarrage .demarrage__texte');
  if (texte) texte.textContent = message;
}

/** Se résout après le clic sur « Démarrer » et l'animation qui le suit. */
async function demarrageDemande(ecran: HTMLElement): Promise<void> {
  const bouton = ecran.querySelector<HTMLButtonElement>('.demarrage__bouton');
  if (!bouton) return;
  await new Promise((suite) => bouton.addEventListener('click', suite, { once: true }));
  ecran.classList.remove('demarrage--attente');
  ecrire('Chargement du réseau…');
  // Aucune attente si l'utilisateur limite les animations.
  if (!calme()) await new Promise((suite) => window.setTimeout(suite, ANIMATION_MS));
}

// Écouté dès l'ouverture de la page : un clic avant la fin du chargement est pris en compte.
const ecran = document.getElementById('demarrage');
const demande = ecran ? demarrageDemande(ecran) : Promise.resolve();

/**
 * Site prêt : efface l'écran de démarrage, une fois « Démarrer » cliqué et l'animation passée.
 * Se résout quand le site devient visible.
 */
export async function terminerDemarrage(): Promise<void> {
  await demande;
  document.getElementById('root')?.removeAttribute('inert');
  if (!ecran || ecran.classList.contains('demarrage--fin')) return;
  ecran.classList.add('demarrage--fin');
  window.setTimeout(() => ecran.remove(), calme() ? 0 : FONDU_MS);
}

/** Le code du site n'a pas pu être chargé : on le dit sur l'écran de démarrage. */
export function demarrageImpossible(): void {
  ecran?.classList.remove('demarrage--attente');
  ecrire('Le site n’a pas pu se charger. Rechargez la page.');
}
