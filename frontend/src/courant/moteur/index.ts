/**
 * Moteur Courant : question → réponse (texte + action sur la carte principale).
 *
 * Mots-clés par défaut. Avec `VITE_COURANT_MOTEUR=serveur`, le LLM du backend choisit
 * l'intention et écrit les textes ; s'il échoue, on retombe sur les mots-clés. Dans les deux cas,
 * la liste, les chiffres et l'action sur la carte sont calculés ici, à partir des données.
 */
import { COMMUNES_CORSE } from '../../utils/placeNames';
import { detecter, trouverCommune } from './detection';
import { type ContexteCarte, type DonneesVent, construireReponse } from './reponses';
import { calculerFaits, demanderAuServeur } from './serveur';
import type { ReponseCourant } from './spec';
import { chargerVent } from './vent';

const MOTEUR = import.meta.env.VITE_COURANT_MOTEUR === 'serveur' ? 'serveur' : 'mots-cles';

export async function repondre(
  question: string,
  ctx: ContexteCarte,
  signal?: AbortSignal,
): Promise<ReponseCourant> {
  const detection = detecter(question);

  if (MOTEUR === 'serveur') {
    try {
      // Le LLM a besoin des rafales pour pouvoir parler du vent.
      const vent = await chargerVent(ctx.lignes);
      const texte = await demanderAuServeur(question, calculerFaits(ctx, vent), signal);
      const commune =
        (texte.lieu ? trouverCommune(texte.lieu, COMMUNES_CORSE) : null) ?? detection.commune;
      const donnees = construireReponse(texte.intention, ctx, { commune, vent });
      return { ...donnees, titre: texte.titre, reponse: texte.reponse, relances: texte.relances };
    } catch (erreur) {
      if (signal?.aborted) throw erreur;
      console.warn('Moteur serveur indisponible, repli sur les mots-clés.', erreur);
    }
  }

  const vent: DonneesVent | null =
    detection.intention === 'vent' ? await chargerVent(ctx.lignes) : null;
  return construireReponse(detection.intention, ctx, { commune: detection.commune, vent });
}

export type { ContexteCarte } from './reponses';
export type { ElementListe, ReponseCourant } from './spec';
