/** Point d'entrée : bouton « Démarrer » et animation d'abord, le site (lourd à charger) ensuite. */
import { demarrageDemande, demarrageImpossible } from './demarrage';

demarrageDemande()
  .then(() => import('./application'))
  .catch((erreur: unknown) => {
    console.error('Chargement du site impossible.', erreur);
    demarrageImpossible();
  });
