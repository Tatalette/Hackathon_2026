/**
 * Couleurs des libellés posés sur la carte, adaptées au fond (sombre ou clair).
 * Ce sont des choix de présentation du fond de carte, pas des états métier.
 */
import type { Rgba } from '../utils/color';

export interface LabelTheme {
  posteText: Rgba;
  posteOutline: Rgba;
  placeText: Rgba;
  placeTextMuted: Rgba;
  placeOutline: Rgba;
}

export const LABEL_THEMES: Record<'dark' | 'light', LabelTheme> = {
  // Fond sombre : texte clair, liseré sombre.
  dark: {
    posteText: [255, 236, 170, 255],
    posteOutline: [11, 37, 64, 230],
    placeText: [255, 255, 255, 255],
    placeTextMuted: [225, 235, 245, 220],
    placeOutline: [11, 37, 64, 220],
  },
  // Fond clair : texte blanc sur liseré sombre pour les lieux, texte sombre pour les postes.
  light: {
    posteText: [25, 30, 35, 255],
    posteOutline: [255, 255, 255, 230],
    placeText: [255, 255, 255, 255],
    placeTextMuted: [250, 250, 250, 230],
    placeOutline: [40, 50, 40, 200],
  },
};
