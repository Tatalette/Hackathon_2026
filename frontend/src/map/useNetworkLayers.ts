/**
 * Assemble les couches deck.gl à partir des données du backend et de l'état d'interface.
 * L'ordre du tableau est l'ordre de dessin : repères du fond, halo de sélection, lignes,
 * postes, puis noms.
 */
import { useMemo } from 'react';
import type { EtatLigne, NetworkGeoJson, NetworkState, StatutPoste, UiConfig } from '../types/api';
import { hexToRgba, type Rgba } from '../utils/color';
import { splitNetwork } from '../utils/network';
import type { StationNames } from '../utils/placeNames';
import { useUiStore } from '../store/uiStore';
import { BASEMAPS } from './basemaps';
import { LABEL_THEMES } from './labelTheme';
import { createLignesHaloLayer, createLignesLayer } from './layers/lignesLayer';
import { createNomsLayer } from './layers/nomsLayer';
import { createPlacesLayers } from './layers/placesLayers';
import { createPostesLayer } from './layers/postesLayer';
import { SOMMETS, VILLES } from './places';
import type { Terrain3D } from './terrain/terrain3d';

/** Halo bleu (couleur d'accent) : plus marqué pour la sélection que pour le survol. */
const HALO_SELECTED: Rgba = [21, 101, 192, 110];
const HALO_HOVERED: Rgba = [21, 101, 192, 60];

export function useNetworkLayers(
  network: NetworkGeoJson | undefined,
  config: UiConfig | undefined,
  /** État du réseau à la date de la timeline ; absent tant qu'il n'est pas chargé. */
  state: NetworkState | undefined,
  names: StationNames,
  offline: boolean,
  /** Relief en 3D ; `null` en 2D (ou tant que les altitudes ne sont pas calculées). */
  terrain: Terrain3D | null,
) {
  const visible = useUiStore((s) => s.visibleLayers);
  const baseMap = useUiStore((s) => s.baseMap);
  const selected = useUiStore((s) => s.selectedLigne);
  const hovered = useUiStore((s) => s.hoveredLigne);
  const split = useMemo(() => (network ? splitNetwork(network) : null), [network]);

  // Le fond hors ligne est clair : on garde alors le thème « light ».
  const theme = LABEL_THEMES[offline ? 'light' : BASEMAPS[baseMap].tone];

  return useMemo(() => {
    const places = [
      ...createPlacesLayers({
        id: 'villes',
        places: VILLES,
        theme,
        visible: visible.villes,
        terrain,
      }),
      ...createPlacesLayers({
        id: 'sommets',
        places: SOMMETS,
        theme,
        visible: visible.sommets,
        terrain,
      }),
    ];
    if (!split || !config) return places;

    // Sans état (date pas encore choisie), tout est affiché « disponible » / « alimenté ».
    const etats = new Map<string, EtatLigne>(state?.lignes.map((l) => [l.id, l.etat]));
    const statuts = new Map(state?.postes.map((p) => [p.id, p.statut]));
    const ligneColors = Object.fromEntries(
      Object.entries(config.states).map(([etat, entry]) => [etat, hexToRgba(entry.color)]),
    ) as Record<EtatLigne, Rgba>;
    const posteColors = Object.fromEntries(
      Object.entries(config.poste_status).map(([statut, entry]) => [
        statut,
        hexToRgba(entry.color),
      ]),
    ) as Record<StatutPoste, Rgba>;
    const etatOf = (id: string): EtatLigne => etats.get(id) ?? 'disponible';
    const stateKey = state?.datetime ?? null;

    const halo = split.lignes.filter(
      (l) => l.properties.id === selected || l.properties.id === hovered,
    );

    return [
      ...places,
      createLignesHaloLayer({
        lignes: halo,
        getColor: (d) => (d.properties.id === selected ? HALO_SELECTED : HALO_HOVERED),
        visible: visible.lignes,
        terrain,
      }),
      createLignesLayer({
        lignes: split.lignes,
        getColor: (d) => ligneColors[etatOf(d.properties.id)],
        isOff: (d) => etatOf(d.properties.id) !== 'disponible',
        visible: visible.lignes,
        stateKey,
        terrain,
      }),
      createPostesLayer({
        postes: split.postes,
        getColor: (d) => posteColors[statuts.get(d.properties.id) ?? 'alimente'],
        visible: visible.postes,
        stateKey,
        terrain,
      }),
      createNomsLayer({ postes: split.postes, names, theme, visible: visible.noms, terrain }),
    ];
  }, [split, config, state, names, visible, theme, terrain, selected, hovered]);
}
