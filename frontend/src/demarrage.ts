/**
 * Écran de démarrage (index.html, styles/demarrage.css). Le clic sur « Démarrer » lance
 * l'animation, seule ; le site n'est chargé qu'ensuite, et l'écran s'efface quand il est prêt.
 */

/** Durée de l'animation avant de charger le site, depuis le clic. */
const ANIMATION_MS = 2800;
/** Durée du fondu de sortie (voir `.demarrage` dans demarrage.css). */
const FONDU_MS = 600;

const calme = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function ecrire(message: string): void {
  const texte = document.querySelector('#demarrage .demarrage__texte');
  if (texte) texte.textContent = message;
}

/** Se résout quand l'utilisateur a cliqué sur « Démarrer » et que l'animation est passée. */
export async function demarrageDemande(): Promise<void> {
  const ecran = document.getElementById('demarrage');
  const bouton = ecran?.querySelector<HTMLButtonElement>('.demarrage__bouton');
  if (!ecran || !bouton) return;
  await new Promise((suite) => bouton.addEventListener('click', suite, { once: true }));
  ecran.classList.remove('demarrage--attente');
  ecrire('Chargement du réseau…');
  // Aucune attente si l'utilisateur limite les animations.
  if (!calme()) await new Promise((suite) => window.setTimeout(suite, ANIMATION_MS));
}

/** Efface l'écran de démarrage ; sans effet les fois suivantes. */
export function terminerDemarrage(): void {
  const ecran = document.getElementById('demarrage');
  if (!ecran || ecran.classList.contains('demarrage--fin')) return;
  ecran.classList.add('demarrage--fin');
  window.setTimeout(() => ecran.remove(), calme() ? 0 : FONDU_MS);
}

/** Le code du site n'a pas pu être chargé : on le dit sur l'écran de démarrage. */
export function demarrageImpossible(): void {
  ecrire('Le site n’a pas pu se charger. Rechargez la page.');
}
