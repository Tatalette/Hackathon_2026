/**
 * Pictogrammes sur les lignes hors service : un par liaison, au milieu du tracé, sur un disque de
 * la couleur de l'état. Si les deux circuits d'une liaison sont hors service, l'état le plus grave
 * l'emporte. Survol et clic donnent la même chose que sur la ligne.
 */
import { IconLayer } from '@deck.gl/layers';
import type { EtatLigne, LigneFeature, UiConfig } from '../../types/api';
import { ALWAYS_ON_TOP, type Terrain3D } from '../terrain/terrain3d';
import { pathFor } from './lignesLayer';

export const ID_PICTOS = 'pictos-lignes';

/** Du plus grave au moins grave : décide du pictogramme d'une liaison à deux circuits. */
const GRAVITE: EtatLigne[] = ['indisponible', 'special', 'consigne', 'fictif'];

const TAILLE_PX = 22;
const TAILLE_SVG = 64;

/** Symbole blanc (ou sombre sur un fond clair) dessiné sur le disque, en coordonnées 0–64. */
const SYMBOLES: Record<Exclude<EtatLigne, 'disponible'>, string> = {
  // Croix : la ligne est coupée.
  indisponible: '<path d="M22 22 42 42M42 22 22 42" stroke-width="7" stroke-linecap="round"/>',
  // Point d'exclamation : situation particulière.
  special:
    '<path d="M32 17v19" stroke-width="7" stroke-linecap="round"/><circle cx="32" cy="46" r="4.5" stroke="none" fill="currentColor"/>',
  // Cadenas : consignation (mise hors tension sous cadenas).
  consigne:
    '<rect x="21" y="30" width="22" height="17" rx="3" stroke="none" fill="currentColor"/><path d="M25.5 30v-5a6.5 6.5 0 0 1 13 0v5" stroke-width="4.5" fill="none"/>',
  // Cadenas dans un cercle en pointillés : consignation simulée.
  fictif:
    '<circle cx="32" cy="32" r="21" stroke-width="2.5" stroke-dasharray="5 4" fill="none"/><rect x="23.5" y="31" width="17" height="13" rx="2.5" stroke="none" fill="currentColor"/><path d="M27 31v-4a5 5 0 0 1 10 0v4" stroke-width="3.5" fill="none"/>',
};

/** Couleur du symbole lisible sur le disque : sombre sur un fond clair, blanc sinon. */
function encre(fond: string): string {
  const n = Number.parseInt(fond.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#1d2329' : '#ffffff';
}

/** Image SVG du pictogramme d'un état, prête pour `IconLayer` (et pour la légende). */
export function urlPicto(etat: Exclude<EtatLigne, 'disponible'>, couleur: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TAILLE_SVG}" height="${TAILLE_SVG}" viewBox="0 0 64 64">` +
    `<circle cx="32" cy="32" r="29" fill="${couleur}" stroke="#ffffff" stroke-width="4"/>` +
    `<g stroke="${encre(couleur)}" color="${encre(couleur)}">${SYMBOLES[etat]}</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Point au milieu d'un tracé (en longueur), altitude comprise en 3D. */
export function milieu(trace: number[][]): number[] {
  if (trace.length === 0) return [0, 0];
  const k = Math.cos(((trace[0]?.[1] ?? 42) * Math.PI) / 180);
  const seg = trace
    .slice(1)
    .map((p, i) =>
      Math.hypot(((p[0] ?? 0) - (trace[i]?.[0] ?? 0)) * k, (p[1] ?? 0) - (trace[i]?.[1] ?? 0)),
    );
  let reste = seg.reduce((s, l) => s + l, 0) / 2;
  for (let i = 0; i < seg.length; i++) {
    const l = seg[i] as number;
    const a = trace[i] as number[];
    const b = trace[i + 1] as number[];
    if (reste <= l) {
      const r = l === 0 ? 0 : reste / l;
      return a.map((v, j) => v + ((b[j] ?? v) - v) * r);
    }
    reste -= l;
  }
  return trace[trace.length - 1] as number[];
}

/** Une ligne par liaison hors service : la plus grave de ses circuits. */
export function lignesAPictogramme(
  lignes: LigneFeature[],
  etatOf: (id: string) => EtatLigne,
): LigneFeature[] {
  const parLiaison = new Map<string, LigneFeature>();
  for (const l of lignes) {
    const etat = etatOf(l.properties.id);
    if (etat === 'disponible') continue;
    const deja = parLiaison.get(l.properties.liaison);
    if (!deja || GRAVITE.indexOf(etat) < GRAVITE.indexOf(etatOf(deja.properties.id))) {
      parLiaison.set(l.properties.liaison, l);
    }
  }
  return [...parLiaison.values()];
}

export interface PictosOptions {
  lignes: LigneFeature[];
  etatOf: (id: string) => EtatLigne;
  config: UiConfig;
  visible: boolean;
  stateKey: unknown;
  terrain: Terrain3D | null;
}

export function createPictosLayer({
  lignes,
  etatOf,
  config,
  visible,
  stateKey,
  terrain,
}: PictosOptions) {
  const getPath = pathFor(terrain);
  return new IconLayer<LigneFeature>({
    id: ID_PICTOS,
    data: lignesAPictogramme(lignes, etatOf),
    visible,
    pickable: true,
    parameters: terrain ? ALWAYS_ON_TOP : {},
    billboard: true,
    getPosition: (d) => milieu(getPath(d)) as [number, number],
    getIcon: (d) => {
      const etat = etatOf(d.properties.id) as Exclude<EtatLigne, 'disponible'>;
      return {
        id: `${etat}-${config.states[etat].color}`,
        url: urlPicto(etat, config.states[etat].color),
        width: TAILLE_SVG,
        height: TAILLE_SVG,
      };
    },
    getSize: TAILLE_PX,
    sizeUnits: 'pixels',
    updateTriggers: { getIcon: stateKey, getPosition: terrain },
  });
}
