/** Point d'entrée : l'écran de démarrage d'abord, puis le site, chargé derrière lui. */
import { demarrageImpossible } from './demarrage';

/** Laisse l'écran de démarrage s'afficher avant de charger le site, plus lourd. */
const PREMIER_AFFICHAGE_MS = 300;

window.setTimeout(() => {
  import('./application').catch((erreur: unknown) => {
    console.error('Chargement du site impossible.', erreur);
    demarrageImpossible();
  });
}, PREMIER_AFFICHAGE_MS);
