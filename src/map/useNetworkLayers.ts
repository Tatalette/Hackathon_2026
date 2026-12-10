/**
 * Assemble les couches deck.gl à partir des données du backend et de l'état d'interface.
 * L'ordre du tableau est l'ordre de dessin : lignes, puis postes, puis noms au-dessus.
 */
import { useMemo } from 'react';
import type { NetworkGeoJson, UiConfig } from '../types/api';
import { hexToRgba } from '../utils/color';
import { splitNetwork } from '../utils/network';
import { useUiStore } from '../store/uiStore';
import { createLignesLayer } from './layers/lignesLayer';
import { createNomsLayer } from './layers/nomsLayer';
import { createPostesLayer } from './layers/postesLayer';

export function useNetworkLayers(
  network: NetworkGeoJson | undefined,
  config: UiConfig | undefined,
) {
  const visible = useUiStore((s) => s.visibleLayers);
  const split = useMemo(() => (network ? splitNetwork(network) : null), [network]);

  return useMemo(() => {
    if (!split || !config) return [];

    // Étape 1 : pas encore d'état réseau → tout est affiché « disponible » / « alimenté ».
    // L'étape 2 branchera ici les états de GET /network/state.
    const ligneColor = hexToRgba(config.states.disponible.color);
    const posteColor = hexToRgba(config.poste_status.alimente.color);

    return [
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
      createNomsLayer({ postes: split.postes, visible: visible.noms }),
    ];
  }, [split, config, visible]);
}
