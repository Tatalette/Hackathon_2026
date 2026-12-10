/**
 * Cycle jour / nuit : deux voiles MapLibre (couches `background`) posés au-dessus du fond de
 * carte mais sous les couches deck.gl du réseau. Le relief et la mer s'assombrissent la nuit
 * (avec une teinte orangée à l'aube et au coucher), les lignes, postes et noms restent vifs.
 */
import type { Map as MapLibreMap } from 'maplibre-gl';

export interface DayNight {
  /** 0 : plein jour, 1 : nuit noire. */
  night: number;
  /** 0 : rien, 1 : soleil sur l'horizon. */
  twilight: number;
}

export const FULL_DAY: DayNight = { night: 0, twilight: 0 };

const VOILES = [
  { id: 'voile-crepuscule', color: '#ff7a2f', opacity: (d: DayNight) => 0.16 * d.twilight },
  { id: 'voile-nuit', color: '#020817', opacity: (d: DayNight) => 0.62 * d.night },
] as const;

/** Fondu entre deux heures, assez court pour suivre la lecture automatique. */
const TRANSITION = { duration: 400, delay: 0 };

/**
 * Pose (si besoin) les voiles sous la première couche deck.gl et règle leur opacité.
 * Sans effet tant que le style n'est pas prêt : on rappelle cette fonction à son chargement.
 */
export function applyDayNight(map: MapLibreMap, dayNight: DayNight): void {
  try {
    // Les couches deck.gl sont des couches « custom », absentes de `getStyle()`.
    const order = map.getLayersOrder();
    const firstDeck = order.find((id) => map.getLayer(id)?.type === 'custom');
    for (const voile of VOILES) {
      if (!map.getLayer(voile.id)) {
        map.addLayer(
          {
            id: voile.id,
            type: 'background',
            paint: {
              'background-color': voile.color,
              'background-opacity': 0,
              'background-opacity-transition': TRANSITION,
            },
          },
          firstDeck,
        );
      } else if (firstDeck) {
        // deck.gl a pu ré-insérer ses couches sous le voile après un changement de style.
        if (order.indexOf(voile.id) > order.indexOf(firstDeck)) map.moveLayer(voile.id, firstDeck);
      }
      const opacity = voile.opacity(dayNight);
      // Pas de mise à jour inutile (la lecture automatique en déclenche beaucoup).
      if (map.getPaintProperty(voile.id, 'background-opacity') !== opacity) {
        map.setPaintProperty(voile.id, 'background-opacity', opacity);
      }
    }
  } catch {
    // Style en cours de chargement : l'événement de chargement rappellera cette fonction.
  }
}
