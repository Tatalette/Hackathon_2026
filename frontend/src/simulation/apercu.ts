/**
 * Aperçu sous la souris pendant un outil de simulation : poste ou groupe à poser, ligne en
 * cours de tracé. Rien n'est ajouté au réseau avant le clic de confirmation.
 */
import { LineLayer, ScatterplotLayer } from '@deck.gl/layers';
import type { Layer } from '@deck.gl/core';
import { ALWAYS_ON_TOP, type Terrain3D, posteAltitude } from '../map/terrain/terrain3d';
import type { Rgba } from '../utils/color';
import type { SimNetwork } from './model';
import type { SimOutil } from './store';

/** Longitude, latitude et altitude affichée (0 en 2D). */
export type PointCarte = [number, number, number];

/** Couches de l'aperçu pour une position de la souris (`null` : souris hors de la carte). */
export type CreerApercu = (souris: PointCarte | null) => Layer[];

const AMBRE: Rgba = [255, 179, 0, 255];
const POSTE: Rgba = [255, 179, 0, 190];
const GROUPE: Rgba = [34, 197, 94, 190];

function point(id: string, position: PointCarte, rayon: number, options: object) {
  return new ScatterplotLayer<PointCarte>({
    id,
    data: [position],
    getPosition: (d) => d,
    getRadius: rayon,
    radiusUnits: 'pixels',
    stroked: true,
    lineWidthUnits: 'pixels',
    billboard: true,
    parameters: ALWAYS_ON_TOP,
    ...options,
  });
}

const anneau = (id: string, position: PointCarte, rayon: number) =>
  point(id, position, rayon, { filled: false, getLineColor: AMBRE, getLineWidth: 3 });

/** Aperçu de l'outil en cours ; `null` si l'outil n'en a pas. */
export function apercuOutil(
  outil: SimOutil,
  reseau: SimNetwork,
  terrain: Terrain3D | null,
): CreerApercu | null {
  if (outil.kind === 'placerPoste' || outil.kind === 'placerGroupe') {
    const poste = outil.kind === 'placerPoste';
    return (souris) =>
      souris
        ? [
            anneau('sim-apercu-anneau', souris, poste ? 13 : 10),
            point('sim-apercu', souris, poste ? 6 : 5, {
              getFillColor: poste ? POSTE : GROUPE,
              getLineColor: [255, 255, 255, 255],
              getLineWidth: 1.5,
            }),
          ]
        : [];
  }
  if (outil.kind !== 'relier') return null;
  const depart = reseau.postes.find((p) => p.id === outil.depuis);
  if (!depart) return null;
  const origine: PointCarte = [
    depart.lon,
    depart.lat,
    terrain ? posteAltitude(terrain, depart.id) : 0,
  ];
  return (souris) => [
    ...(souris
      ? [
          new LineLayer<{ from: PointCarte; to: PointCarte }>({
            id: 'sim-trace',
            data: [{ from: origine, to: souris }],
            getSourcePosition: (d) => d.from,
            getTargetPosition: (d) => d.to,
            getColor: [255, 179, 0, 230],
            getWidth: 2.5,
            widthUnits: 'pixels',
            parameters: ALWAYS_ON_TOP,
          }),
        ]
      : []),
    anneau('sim-apercu-anneau', origine, 13),
  ];
}
