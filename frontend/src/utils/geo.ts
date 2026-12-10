/**
 * Emprise de navigation autorisée, au format MapLibre [[ouest, sud], [est, nord]].
 * Assez large pour que la carte plein écran (jusqu'à ~2000 px) puisse montrer l'île entière :
 * MapLibre zoome sinon jusqu'à ce que la vue tienne dans cette emprise.
 */
export const CORSE_MAX_BOUNDS: [[number, number], [number, number]] = [
  [5.4, 40.0],
  [12.7, 44.3],
];

/** Emprise de l'île, utilisée pour le cadrage initial. */
export const CORSE_BOUNDS: [[number, number], [number, number]] = [
  [8.53, 41.36],
  [9.57, 43.02],
];

/** Marge (pixels) autour de l'île lors du cadrage initial. */
export const CORSE_FIT_PADDING = 24;

/** Emprise `[[ouest, sud], [est, nord]]` d'une liste de coordonnées `[lon, lat]`. */
export function boundsOf(
  coords: readonly (readonly number[])[],
): [[number, number], [number, number]] {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [lon = NaN, lat = NaN] of coords) {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  return [
    [w, s],
    [e, n],
  ];
}
