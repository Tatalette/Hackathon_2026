/**
 * Mode daltonien : palettes de remplacement pour les couleurs de `GET /config/ui` (états des
 * lignes, alimentation des postes, secours, niveaux d'alerte). Toute la carte, la légende et les
 * infobulles lisent ces couleurs : changer le mode les recolore partout.
 *
 * Palettes tirées de Okabe & Ito (2008), lisibles avec les déficits courants ; les paires à ne
 * pas confondre (disponible / indisponible, risque / non alimenté) diffèrent aussi en luminosité.
 */
import type { UiConfig, UiEntry } from '../types/api';

export type Daltonisme = 'aucun' | 'protanopie' | 'deuteranopie' | 'tritanopie';

export const DALTONISMES: { id: Daltonisme; label: string; detail: string }[] = [
  { id: 'aucun', label: 'Couleurs standard', detail: 'Palette habituelle' },
  { id: 'protanopie', label: 'Protanopie', detail: 'Rouge peu perçu (rouge / vert)' },
  { id: 'deuteranopie', label: 'Deutéranopie', detail: 'Vert peu perçu (rouge / vert)' },
  { id: 'tritanopie', label: 'Tritanopie', detail: 'Bleu peu perçu (bleu / jaune)' },
];

type Palette = {
  [
    K in keyof Pick<UiConfig, 'states' | 'poste_status' | 'secours_status' | 'alert_levels'>
  ]: Partial<Record<keyof UiConfig[K], string>>;
};

/** Rouge / vert (protanopie et deutéranopie) : bleu, jaune, orange, vermillon. */
const ROUGE_VERT: Palette = {
  states: {
    disponible: '#F0E442',
    consigne: '#B0B0B0',
    indisponible: '#56B4E9',
    special: '#E69F00',
    fictif: '#CC79A7',
  },
  poste_status: { alimente: '#0072B2', risque_n1: '#F0E442', non_alimente: '#D55E00' },
  secours_status: { total: '#0072B2', partiel: '#F0E442', nul: '#D55E00', inconnu: '#999999' },
  alert_levels: { critique: '#D55E00', majeur: '#F0E442', info: '#0072B2' },
};

/** Bleu / jaune (tritanopie) : turquoise, rouge, rose. */
const BLEU_JAUNE: Palette = {
  states: {
    disponible: '#2EC4B6',
    consigne: '#9E9E9E',
    indisponible: '#E53935',
    special: '#FF8FB1',
    fictif: '#FFFFFF',
  },
  poste_status: { alimente: '#2EC4B6', risque_n1: '#FF8FB1', non_alimente: '#B71C1C' },
  secours_status: { total: '#2EC4B6', partiel: '#FF8FB1', nul: '#B71C1C', inconnu: '#9E9E9E' },
  alert_levels: { critique: '#B71C1C', majeur: '#FF8FB1', info: '#2EC4B6' },
};

const PALETTES: Record<Exclude<Daltonisme, 'aucun'>, Palette> = {
  protanopie: ROUGE_VERT,
  deuteranopie: ROUGE_VERT,
  tritanopie: BLEU_JAUNE,
};

function recolorer<K extends string>(
  entrees: Record<K, UiEntry>,
  couleurs: Partial<Record<K, string>>,
): Record<K, UiEntry> {
  const out = { ...entrees };
  for (const cle of Object.keys(entrees) as K[]) {
    const couleur = couleurs[cle];
    if (couleur) out[cle] = { ...entrees[cle], color: couleur };
  }
  return out;
}

/** Configuration de l'interface aux couleurs du mode choisi (inchangée en mode standard). */
export function adapterConfig(config: UiConfig, mode: Daltonisme): UiConfig {
  if (mode === 'aucun') return config;
  const p = PALETTES[mode];
  return {
    ...config,
    states: recolorer(config.states, p.states),
    poste_status: recolorer(config.poste_status, p.poste_status),
    secours_status: recolorer(config.secours_status, p.secours_status),
    alert_levels: recolorer(config.alert_levels, p.alert_levels),
  };
}
