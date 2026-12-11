/**
 * Assemble les couches deck.gl à partir des données du backend et de l'état d'interface.
 * L'ordre du tableau est l'ordre de dessin : repères du fond, halo de sélection, liaisons
 * SACOI / SARCO (mode « tension »), lignes, postes, puis noms.
 * Les lignes sont colorées selon `colorMode` : état (défaut), tension ou rafale prévue.
 */
import { useMemo } from 'react';
import type {
  EtatLigne,
  GroupeElectrogene,
  LigneFeature,
  LigneHtaFeature,
  NetworkGeoJson,
  NetworkState,
  StatutPoste,
  UiConfig,
} from '../types/api';
import { useGroupesElectrogenes, useHtaGeometrie } from '../api/queries';
import { hexToRgba, type Rgba } from '../utils/color';
import { parseLigneId, splitNetwork } from '../utils/network';
import type { StationNames } from '../utils/placeNames';
import { useUiStore } from '../store/uiStore';
import { BASEMAPS } from './basemaps';
import { calendrierApparition } from './apparition';
import { prioritesPostes } from './etiquettes';
import { couleurTension, couleurVent } from './colorModes';
import { couleurCharge } from '../utils/charges';
import { LABEL_THEMES } from './labelTheme';
import { createGroupesElecLayer } from './layers/groupesElecLayer';
import { createInterconnexionsLayer } from './layers/interconnexionsLayer';
import {
  ID_LIGNES_HALO,
  createLignesHaloLayer,
  createLignesLayer,
  createLignesTisseesLayer,
} from './layers/lignesLayer';
import { createLignesHtaLayer } from './layers/lignesHtaLayer';
import { createNomsLayer } from './layers/nomsLayer';
import { createPictosLayer } from './layers/pictosLayer';
import { createPlacesLayers } from './layers/placesLayers';
import { createPostesGlowLayer, createPostesLayer } from './layers/postesLayer';
import { createSurvolHaloLayer, createSurvolLayers } from './layers/survolLayer';
import { COMMUNES, SOMMETS, VILLES } from './places';
import type { Terrain3D } from './terrain/terrain3d';

/** Halo bleu (couleur d'accent) : plus marqué pour la sélection que pour le survol. */
const HALO_SELECTED: Rgba = [21, 101, 192, 110];
/** Halo ambre : lignes mises en avant par l'assistant Courant. */
const HALO_COURANT: Rgba = [255, 179, 0, 120];

export function useNetworkLayers(
  network: NetworkGeoJson | undefined,
  config: UiConfig | undefined,
  /** État du réseau à la date de la timeline ; absent tant qu'il n'est pas chargé. */
  state: NetworkState | undefined,
  names: StationNames,
  offline: boolean,
  /** Relief en 3D ; `null` en 2D (ou tant que les altitudes ne sont pas calculées). */
  terrain: Terrain3D | null,
  /** Rafale maximale prévue demain par ligne (km/h) ; `null` si non chargée. */
  rafales: Map<string, number> | null,
  /** Groupes électrogènes du mode simulation ; `null` : ceux du backend. */
  groupesSimulation: GroupeElectrogene[] | null = null,
) {
  const visible = useUiStore((s) => s.visibleLayers);
  const baseMap = useUiStore((s) => s.baseMap);
  const selected = useUiStore((s) => s.selectedLigne);
  const hovered = useUiStore((s) => s.hoveredLigne);
  const colorMode = useUiStore((s) => s.colorMode);
  const highlighted = useUiStore((s) => s.highlighted);
  const filtre = useUiStore((s) => s.filtre);
  const viewMode = useUiStore((s) => s.viewMode);
  const split = useMemo(() => (network ? splitNetwork(network) : null), [network]);
  const htaGeo = useHtaGeometrie();
  const groupesElec = useGroupesElectrogenes();
  const htaLignes = useMemo(
    () => (htaGeo.data?.features ?? []) as LigneHtaFeature[],
    [htaGeo.data],
  );

  // Apparition en toile au premier affichage et à chaque bascule 2D ⇄ 3D (y compris quand le
  // relief arrive et que les lignes passent du plat au profil du terrain).
  const calendrier = useMemo(
    () => (split ? calendrierApparition(split.lignes, split.postes) : null),
    [split],
  );
  const priorites = useMemo(
    () => (split ? prioritesPostes(split.postes, split.lignes) : new Map<string, number>()),
    [split],
  );
  // Clé de l'animation : change à chaque bascule 2D ⇄ 3D et quand le relief arrive.
  const cle = calendrier ? `${viewMode}|${terrain ? 'relief' : 'plat'}` : null;
  const apparition = useMemo(
    () => (cle && calendrier ? { cle, fin: calendrier.fin } : null),
    [cle, calendrier],
  );

  // Le fond hors ligne est clair : on garde alors le thème « light ».
  const theme = LABEL_THEMES[offline ? 'light' : BASEMAPS[baseMap].tone];
  const groupesBackend = groupesElec.data;

  const layers = useMemo(() => {
    const places = [
      ...createPlacesLayers({
        id: 'villes',
        places: VILLES,
        theme,
        visible: visible.villes,
        terrain,
      }),
      ...createPlacesLayers({
        id: 'communes',
        places: COMMUNES,
        theme,
        visible: visible.communes && !filtre,
        terrain,
      }),
      ...createPlacesLayers({
        id: 'sommets',
        places: SOMMETS,
        theme,
        // Un filtre du chat ne garde que l'utile : les villes restent comme repères.
        visible: visible.sommets && !filtre,
        terrain,
      }),
    ];
    // Points des repères sous le réseau ; leurs noms au premier plan (ajoutés en dernier).
    const placesPoints = places.filter((l) => l.id.endsWith('-points'));
    const placesNoms = places.filter((l) => !l.id.endsWith('-points'));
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
    // Postes touchés par au moins une ligne disponible (aura verte ; rouge sinon).
    const connectes = new Set<string>();
    for (const l of split.lignes) {
      if (etatOf(l.properties.id) !== 'disponible') continue;
      const { posteA, posteB } = parseLigneId(l.properties.id);
      connectes.add(posteA);
      connectes.add(posteB);
    }
    // deck.gl compare les déclencheurs élément par élément : nouvelle date, mode ou prévision.
    // `config` en fait partie : le mode daltonien change les couleurs sans changer l'état.
    // L'état lui-même en fait partie : la charge change aussi quand on coupe une ligne en simulation.
    const stateKey = [state?.datetime ?? null, colorMode, rafales, config, state];
    // Charge recalculée : jaune → orange → rouge (couleurs « en service », « spécial »,
    // « indisponible » de la config, pour suivre aussi le mode daltonien).
    const charges = new Map(state?.lignes.map((l) => [l.id, l.charge]));
    const seuilsCharge = state?.seuils_charge;
    const degrade: [Rgba, Rgba, Rgba] = [
      ligneColors.disponible,
      ligneColors.special,
      ligneColors.indisponible,
    ];
    const ligneColor = (d: LigneFeature): Rgba => {
      if (colorMode === 'tension') return hexToRgba(couleurTension(d.properties.tension_kv));
      if (colorMode === 'vent')
        return hexToRgba(couleurVent(rafales?.get(d.properties.id), config));
      const etat = etatOf(d.properties.id);
      const charge = charges.get(d.properties.id);
      if (etat === 'disponible' && charge && seuilsCharge)
        return couleurCharge(charge.taux, seuilsCharge, degrade);
      return ligneColors[etat];
    };

    // Filtre du chat : seuls les lignes et postes de la réponse restent sur la carte.
    const lignesFiltre = filtre ? new Set(filtre.lignes) : null;
    const postesFiltre = filtre ? new Set(filtre.postes) : null;
    const lignes = lignesFiltre
      ? split.lignes.filter((l) => lignesFiltre.has(l.properties.id))
      : split.lignes;
    const postes = postesFiltre
      ? split.postes.filter((p) => postesFiltre.has(p.properties.id))
      : split.postes;

    const misEnAvant = new Set(highlighted);
    const halo = lignes.filter(
      (l) => l.properties.id === selected || misEnAvant.has(l.properties.id),
    );
    const haloColor = (d: LigneFeature): Rgba =>
      d.properties.id === selected ? HALO_SELECTED : HALO_COURANT;

    return [
      ...placesPoints,
      // Moyenne tension sous tout le réseau haute tension (halos, lignes, postes).
      createLignesHtaLayer({ lignes: htaLignes, visible: visible.lignesHta, terrain }),
      createLignesHaloLayer({
        lignes: halo,
        getColor: haloColor,
        visible: visible.lignes,
        terrain,
      }),
      createInterconnexionsLayer({
        visible: visible.lignes && colorMode === 'tension' && !filtre,
        terrain,
      }),
      createLignesLayer({
        lignes,
        getColor: ligneColor,
        isOff: (d) => etatOf(d.properties.id) !== 'disponible',
        visible: visible.lignes,
        stateKey,
        terrain,
      }),
      createLignesTisseesLayer({
        lignes,
        getColor: ligneColor,
        isOff: (d) => etatOf(d.properties.id) !== 'disponible',
        stateKey,
        terrain,
        calendrier,
      }),
      createPostesGlowLayer({
        // Avec un filtre du chat, seulement autour des postes affichés.
        postes,
        isConnected: (d) => connectes.has(d.properties.id),
        visible: visible.postes,
        stateKey,
        terrain,
      }),
      createPostesLayer({
        postes,
        getColor: (d) => posteColors[statuts.get(d.properties.id) ?? 'alimente'],
        visible: visible.postes,
        stateKey,
        terrain,
      }),
      createGroupesElecLayer({
        groupes: groupesSimulation ?? groupesBackend ?? [],
        visible: visible.groupesElec,
        terrain,
      }),
      // Pictogramme au milieu de chaque liaison hors service.
      createPictosLayer({
        lignes,
        etatOf,
        config,
        visible: visible.lignes,
        stateKey,
        terrain,
      }),
      // Noms en dernier : au premier plan, ceux des villes tout en haut.
      createNomsLayer({ postes, names, theme, visible: visible.noms, terrain, priorites }),
      ...placesNoms,
    ];
  }, [
    split,
    config,
    state,
    names,
    visible,
    theme,
    terrain,
    selected,
    colorMode,
    highlighted,
    filtre,
    rafales,
    calendrier,
    priorites,
    htaLignes,
    groupesBackend,
    groupesSimulation,
  ]);

  // Survol d'une liaison : calculé à part, pour qu'un changement de survol ne reconstruise pas
  // tout le réseau (la souris saccadait en passant d'un circuit à l'autre).
  // Passer d'un circuit à l'autre de la même liaison ne change rien à la surbrillance.
  const liaisonSurvolee = split?.lignes.find((l) => l.properties.id === hovered)?.properties
    .liaison;
  const survol = useMemo(() => {
    const circuits =
      liaisonSurvolee && visible.lignes
        ? (split?.lignes.filter(
            (l) =>
              l.properties.liaison === liaisonSurvolee &&
              (!filtre || filtre.lignes.includes(l.properties.id)),
          ) ?? [])
        : [];
    return {
      halo: createSurvolHaloLayer({ circuits, terrain }),
      dessus: createSurvolLayers({ circuits, postes: split?.postes ?? [], names, terrain }),
    };
  }, [split, liaisonSurvolee, filtre, visible.lignes, names, terrain]);

  const tout = useMemo(() => {
    // Halo du survol juste au-dessus du halo de sélection ; anneaux et noms par-dessus tout.
    const i = layers.findIndex((l) => l?.id === ID_LIGNES_HALO);
    if (i < 0) return layers;
    return [...layers.slice(0, i + 1), survol.halo, ...layers.slice(i + 1), ...survol.dessus];
  }, [layers, survol]);

  return { layers: tout, apparition };
}
