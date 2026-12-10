/**
 * Capture de la carte seule (fond, réseau, noms), sans l'interface autour : le canvas MapLibre
 * contient aussi les couches deck.gl (mode entrelacé). L'image est lue pendant l'événement
 * `idle` / `render`, juste après le dessin : pas besoin de `preserveDrawingBuffer`, qui
 * recopierait l'image à chaque rendu. Un export SVG n'est pas possible (rendu WebGL).
 */
import type { Map as MapLibreMap } from 'maplibre-gl';

let carte: MapLibreMap | null = null;
/** Attente maximale du chargement complet de la carte avant capture. */
const IDLE_MAX_MS = 5000;

/** Appelé par MapView à la création (et avec `null` à la destruction) de la carte. */
export function enregistrerCarte(map: MapLibreMap | null): void {
  carte = map;
}

/** Image PNG de la carte telle qu'affichée ; `null` si la carte n'est pas prête. */
export function capturerCarte(): Promise<Blob | null> {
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
      resolve(map.getCanvas().toDataURL('image/png'));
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
