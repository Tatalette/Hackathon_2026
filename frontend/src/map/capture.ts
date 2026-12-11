/**
 * Capture de la carte seule (fond, réseau, noms), sans l'interface autour : le canvas MapLibre
 * contient aussi les couches deck.gl (mode entrelacé). L'image est lue pendant l'événement
 * `idle` / `render`, juste après le dessin : pas besoin de `preserveDrawingBuffer`, qui
 * recopierait l'image à chaque rendu. Un export SVG n'est pas possible (rendu WebGL).
 */
import type { LngLatBoundsLike, Map as MapLibreMap } from 'maplibre-gl';

/** Emprise `[[ouest, sud], [est, nord]]`. */
export type Emprise = [[number, number], [number, number]];

let carte: MapLibreMap | null = null;
/** Attente maximale du chargement complet de la carte avant capture. */
const IDLE_MAX_MS = 5000;

/** Appelé par MapView à la création (et avec `null` à la destruction) de la carte. */
export function enregistrerCarte(map: MapLibreMap | null): void {
  carte = map;
}

/**
 * Cadre la carte sur `emprise` (vue du dessus, nord en haut), sans animation. Renvoie la fonction
 * qui remet la vue d'avant ; `null` si la carte n'est pas prête.
 */
export function cadrerCarte(emprise: Emprise, marge: number): (() => void) | null {
  const map = carte;
  if (!map) return null;
  const avant = {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
  map.fitBounds(emprise as LngLatBoundsLike, {
    padding: marge,
    bearing: 0,
    pitch: 0,
    animate: false,
  });
  return () => map.jumpTo(avant);
}

/** Rectangle (pixels du canvas) qui contient `emprise` à l'écran, plus `marge` pixels CSS. */
function rectangle(map: MapLibreMap, emprise: Emprise, marge: number) {
  const canvas = map.getCanvas();
  const ratio = canvas.width / (canvas.clientWidth || canvas.width);
  const [[ouest, sud], [est, nord]] = emprise;
  const a = map.project([ouest, nord]);
  const b = map.project([est, sud]);
  const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - marge) * ratio));
  const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - marge) * ratio));
  const x1 = Math.min(canvas.width, Math.ceil((Math.max(a.x, b.x) + marge) * ratio));
  const y1 = Math.min(canvas.height, Math.ceil((Math.max(a.y, b.y) + marge) * ratio));
  return { x: x0, y: y0, largeur: Math.max(1, x1 - x0), hauteur: Math.max(1, y1 - y0) };
}

/** Image d'une partie du canvas, lue juste après un dessin (comme `toDataURL`). */
function decouper(map: MapLibreMap, emprise: Emprise, marge: number): string {
  const r = rectangle(map, emprise, marge);
  const sortie = document.createElement('canvas');
  sortie.width = r.largeur;
  sortie.height = r.hauteur;
  sortie
    .getContext('2d')
    ?.drawImage(map.getCanvas(), r.x, r.y, r.largeur, r.hauteur, 0, 0, r.largeur, r.hauteur);
  return sortie.toDataURL('image/png');
}

/**
 * Image PNG de la carte telle qu'affichée ; `null` si la carte n'est pas prête. Avec `zone`,
 * l'image est réduite à cette emprise (plus la marge), par exemple l'île seule.
 */
export function capturerCarte(zone?: { emprise: Emprise; marge: number }): Promise<Blob | null> {
  const map = carte;
  if (!map) return Promise.resolve(null);
  return new Promise<string>((resolve) => {
    // Lecture synchrone (`toDataURL`) juste après une image complète.
    // On attend que la carte ait fini de charger et de dessiner (tuiles comprises), sinon les
    // tuiles en cours manquent à l'image. Une carte qui s'anime ne devient jamais « idle » : au
    // bout du délai, on lit l'image au prochain dessin.
    let fait = false;
    const lire = () => {
      if (fait) return;
      fait = true;
      window.clearTimeout(secours);
      resolve(
        zone ? decouper(map, zone.emprise, zone.marge) : map.getCanvas().toDataURL('image/png'),
      );
    };
    const secours = window.setTimeout(() => {
      map.once('render', lire);
      map.triggerRepaint();
    }, IDLE_MAX_MS);
    map.once('idle', lire);
    map.triggerRepaint();
  })
    .then((url) => fetch(url))
    .then((r) => r.blob())
    .catch(() => null);
}
