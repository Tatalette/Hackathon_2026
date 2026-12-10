/**
 * Assemble les couches deck.gl à partir des données du backend et de l'état d'interface.
 * L'ordre du tableau est l'ordre de dessin : repères du fond, lignes, postes, puis noms.
 */
import { useMemo } from 'react';
import type { NetworkGeoJson, UiConfig } from '../types/api';
import { hexToRgba } from '../utils/color';
import { splitNetwork } from '../utils/network';
import { useUiStore } from '../store/uiStore';
import { BASEMAPS } from './basemaps';
import { LABEL_THEMES } from './labelTheme';
import { createLignesLayer } from './layers/lignesLayer';
import { createNomsLayer } from './layers/nomsLayer';
import { createPlacesLayers } from './layers/placesLayers';
import { createPostesLayer } from './layers/postesLayer';
import { SOMMETS, VILLES } from './places';

export function useNetworkLayers(
  network: NetworkGeoJson | undefined,
  config: UiConfig | undefined,
  offline: boolean,
) {
  const visible = useUiStore((s) => s.visibleLayers);
  const baseMap = useUiStore((s) => s.baseMap);
  const split = useMemo(() => (network ? splitNetwork(network) : null), [network]);

  // Le fond hors ligne est clair : on garde alors le thème « light ».
  const theme = LABEL_THEMES[offline ? 'light' : BASEMAPS[baseMap].tone];

  return useMemo(() => {
    const places = [
      ...createPlacesLayers({ id: 'villes', places: VILLES, theme, visible: visible.villes }),
      ...createPlacesLayers({ id: 'sommets', places: SOMMETS, theme, visible: visible.sommets }),
    ];
    if (!split || !config) return places;

    // Étape 1 : pas encore d'état réseau → tout est affiché « disponible » / « alimenté ».
    // L'étape 2 branchera ici les états de GET /network/state.
    const ligneColor = hexToRgba(config.states.disponible.color);
    const posteColor = hexToRgba(config.poste_status.alimente.color);

    return [
      ...places,
      createLignesLayer({
        lignes: split.lignes,
        getColor: () => ligneColor,
        visible: visible.lignes,
      }),
      createPostesLayer({
        postes: split.postes,
        getColor: () => posteColor,
        visible: visible.postes,
      }),
      createNomsLayer({ postes: split.postes, theme, visible: visible.noms }),
    ];
  }, [split, config, visible, theme]);
}
