/**
 * Assemble les couches deck.gl à partir des données du backend et de l'état d'interface.
 * L'ordre du tableau est l'ordre de dessin : lignes, puis postes, puis noms au-dessus.
 */
import { useMemo } from 'react';
import type { EtatLigne, NetworkGeoJson, NetworkState, UiConfig } from '../types/api';
import { hexToRgba, type Rgba } from '../utils/color';
import { splitNetwork } from '../utils/network';
import type { StationNames } from '../utils/placeNames';
import { useUiStore } from '../store/uiStore';
import { createLignesHaloLayer, createLignesLayer } from './layers/lignesLayer';
import { createNomsLayer } from './layers/nomsLayer';
import { createPostesLayer } from './layers/postesLayer';

/** Halo bleu (couleur d'accent) : plus marqué pour la sélection que pour le survol. */
const HALO_SELECTED: Rgba = [21, 101, 192, 110];
const HALO_HOVERED: Rgba = [21, 101, 192, 60];

export function useNetworkLayers(
  network: NetworkGeoJson | undefined,
  config: UiConfig | undefined,
  state: NetworkState | undefined,
  names: StationNames,
) {
  const visible = useUiStore((s) => s.visibleLayers);
  const selected = useUiStore((s) => s.selectedLigne);
  const hovered = useUiStore((s) => s.hoveredLigne);
  const split = useMemo(() => (network ? splitNetwork(network) : null), [network]);

  return useMemo(() => {
    if (!split || !config) return [];

    // Sans état (date pas encore choisie), tout est affiché « disponible » / « alimenté ».
    const etats = new Map<string, EtatLigne>(state?.lignes.map((l) => [l.id, l.etat]));
    const alimentes = new Map(state?.postes.map((p) => [p.id, p.alimente]));
    const ligneColors = Object.fromEntries(
      Object.entries(config.states).map(([etat, entry]) => [etat, hexToRgba(entry.color)]),
    ) as Record<EtatLigne, Rgba>;
    const posteOn = hexToRgba(config.poste_status.alimente.color);
    const posteOff = hexToRgba(config.poste_status.non_alimente.color);
    const etatOf = (id: string): EtatLigne => etats.get(id) ?? 'disponible';

    const halo = split.lignes.filter(
      (l) => l.properties.id === selected || l.properties.id === hovered,
    );

    return [
      createLignesHaloLayer({
        lignes: halo,
        getColor: (d) => (d.properties.id === selected ? HALO_SELECTED : HALO_HOVERED),
        visible: visible.lignes,
      }),
      createLignesLayer({
        lignes: split.lignes,
        getColor: (d) => ligneColors[etatOf(d.properties.id)],
        isOff: (d) => etatOf(d.properties.id) !== 'disponible',
        visible: visible.lignes,
        stateKey: state?.datetime ?? null,
      }),
      createPostesLayer({
        postes: split.postes,
        getColor: (d) => (alimentes.get(d.properties.id) === false ? posteOff : posteOn),
        visible: visible.postes,
        stateKey: state?.datetime ?? null,
      }),
      createNomsLayer({ postes: split.postes, names, visible: visible.noms }),
    ];
  }, [split, config, state, names, visible, selected, hovered]);
}
