/**
 * Tri des étiquettes à l'écran (voir etiquettes.ts) : projette chaque texte (et chaque point de
 * ville) des couches qui portent `prioriteEtiquette`, garde les plus importants qui ne se
 * chevauchent pas et ne touchent pas un point de poste, puis ne passe à ces couches que ceux-là.
 */
import { type Accessor, Layer, type LayersList } from '@deck.gl/core';
import { ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  type Boite,
  type Candidat,
  type EtiquetteProps,
  type ObstacleProps,
  boiteTexte,
  choisirEtiquettes,
} from './etiquettes';

/** Index des textes gardés, par identifiant de couche. */
export type EtiquettesVisibles = Map<string, Set<number>>;

/** Liseré autour des lettres (px), compté dans la boîte. */
const LISERE_PX = 2;

let contexte: CanvasRenderingContext2D | null = null;
const largeurs = new Map<string, number>();

function largeurTexte(texte: string, police: string): number {
  const cle = `${police}|${texte}`;
  const connue = largeurs.get(cle);
  if (connue !== undefined) return connue;
  contexte ??= document.createElement('canvas').getContext('2d');
  if (!contexte) return texte.length * 7;
  contexte.font = police;
  const largeur = contexte.measureText(texte).width;
  largeurs.set(cle, largeur);
  return largeur;
}

/** Valeur d'un accesseur deck.gl : fonction de l'objet, ou constante. */
function lire<D, T>(accesseur: Accessor<D, T> | undefined, d: D, defaut: T): T {
  if (accesseur === undefined) return defaut;
  return typeof accesseur === 'function'
    ? (accesseur as (d: D, info: never) => T)(d, {} as never)
    : accesseur;
}

type Props = Partial<EtiquetteProps<unknown> & ObstacleProps<unknown>>;
const props = (l: Layer): Props => l.props as unknown as Props;

/** Couches filtrées par le tri : textes et points portant `prioriteEtiquette`. */
function estTriee(l: unknown): l is TextLayer | ScatterplotLayer {
  return (
    (l instanceof TextLayer || l instanceof ScatterplotLayer) &&
    typeof props(l).prioriteEtiquette === 'function'
  );
}

/** Couches de points qui font obstacle aux noms (points des postes). */
function estObstacle(l: unknown): l is ScatterplotLayer {
  return l instanceof ScatterplotLayer && props(l).obstacleEtiquette === true;
}

/** Les obstacles passent après les noms des villes et avant tout le reste. */
const PRIORITE_OBSTACLE = 480;

function ecranDe(map: MapLibreMap, position: ArrayLike<number>) {
  return map.project([position[0] ?? 0, position[1] ?? 0]);
}

/** Boîte d'un point : rayon et contour en pixels. */
function boitePoint(layer: ScatterplotLayer, d: unknown, map: MapLibreMap): Boite {
  const p = layer.props as ScatterplotLayer<unknown>['props'];
  const position = lire(p.getPosition, d, [0, 0, 0]) as unknown as ArrayLike<number>;
  const { x, y } = ecranDe(map, position);
  const r = lire(p.getRadius, d, 1) + lire(p.getLineWidth, d, 0);
  return [x - r, y - r, x + r, y + r];
}

/** Boîte d'un texte, police et position comme deck.gl les dessine. */
function boiteEtiquette(layer: TextLayer, d: unknown, map: MapLibreMap): [Boite, string] {
  const p = layer.props as TextLayer<unknown>['props'];
  const position = lire(p.getPosition, d, [0, 0, 0]) as unknown as ArrayLike<number>;
  const texte = String(lire(p.getText, d, ''));
  const taille = lire(p.getSize, d, 12);
  const [dx, dy] = lire(p.getPixelOffset, d, [0, 0]);
  const police = `${p.fontWeight} ${taille}px ${p.fontFamily}`;
  const ecran = ecranDe(map, position);
  const boite = boiteTexte(
    ecran.x + dx,
    ecran.y + dy,
    largeurTexte(texte, police) + 2 * LISERE_PX,
    taille + 2 * LISERE_PX,
    lire(p.getTextAnchor, d, 'middle'),
    lire(p.getAlignmentBaseline, d, 'center'),
  );
  return [boite, texte];
}

/** Textes et points à garder pour la vue actuelle de la carte. */
export function etiquettesVisibles(layers: LayersList, map: MapLibreMap): EtiquettesVisibles {
  const candidats: Candidat[] = [];
  for (const couche of layers) {
    if (!(couche instanceof Layer) || !couche.props.visible) continue;
    const data = couche.props.data;
    if (!Array.isArray(data)) continue;
    const p = props(couche);
    if (estObstacle(couche)) {
      data.forEach((d, i) => {
        candidats.push({
          cle: `${couche.id}|${i}`,
          boite: boitePoint(couche, d, map),
          priorite: PRIORITE_OBSTACLE,
          ancre: p.ancreEtiquette?.(d),
          obstacle: true,
        });
      });
    } else if (estTriee(couche) && p.prioriteEtiquette) {
      const priorite = p.prioriteEtiquette;
      data.forEach((d, i) => {
        const [boite, texte] =
          couche instanceof TextLayer
            ? boiteEtiquette(couche, d, map)
            : [boitePoint(couche, d, map), undefined];
        candidats.push({
          cle: `${couche.id}|${i}`,
          texte,
          boite,
          priorite: priorite(d),
          ancre: p.ancreEtiquette?.(d),
          auDessus: p.auDessusDesPoints === true,
        });
      });
    }
  }
  const gardees = choisirEtiquettes(candidats);
  const visibles: EtiquettesVisibles = new Map();
  for (const cle of gardees) {
    const sep = cle.lastIndexOf('|');
    const id = cle.slice(0, sep);
    const set = visibles.get(id) ?? new Set<number>();
    set.add(Number(cle.slice(sep + 1)));
    visibles.set(id, set);
  }
  return visibles;
}

/** Empreinte d'une sélection, pour ne mettre la carte à jour que si elle change. */
export function empreinte(visibles: EtiquettesVisibles): string {
  return [...visibles.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, set]) => `${id}:${[...set].sort((a, b) => a - b).join(',')}`)
    .join(';');
}

/** Textes filtrés déjà calculés : même tableau tant que la sélection ne change pas (deck.gl ne
 *  recalcule alors rien). */
const filtres = new WeakMap<object, { cle: string; data: unknown[] }>();

/** Couches avec seulement les textes gardés ; `null` : pas encore de tri, tout est affiché. */
export function filtrerEtiquettes(
  layers: LayersList,
  visibles: EtiquettesVisibles | null,
): LayersList {
  if (!visibles) return layers;
  return layers.map((l) => {
    if (!estTriee(l)) return l;
    const data = l.props.data;
    if (!Array.isArray(data)) return l;
    const set = visibles.get(l.id) ?? new Set<number>();
    const cle = [...set].sort((a, b) => a - b).join(',');
    let filtre = filtres.get(data);
    if (filtre?.cle !== cle) {
      filtre = { cle, data: data.filter((_, i) => set.has(i)) };
      filtres.set(data, filtre);
    }
    return l.clone({ data: filtre.data });
  });
}
