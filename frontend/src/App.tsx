import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PickingInfo } from '@deck.gl/core';
import { LineLayer, ScatterplotLayer } from '@deck.gl/layers';
import { api } from './api/endpoints';
import { errorMessage } from './api/errors';
import {
  VARIABLE_RAFALES,
  queryKeys,
  useGroupesElectrogenes,
  useNetwork,
  useNetworkState,
  useRafalesGrille,
  useTimelineRange,
  useUiConfig,
} from './api/queries';
import { queryClient } from './api/queryClient';
import { AppHeader } from './components/AppHeader';
import { LayerToggles } from './components/LayerToggles';
import { AideCarte } from './components/AideCarte';
import { ConsignationMenu } from './components/ConsignationMenu';
import { ConsignationsPanel } from './components/ConsignationsPanel';
import { LignesPanel } from './components/LignesPanel';
import { ReglagesCarte } from './components/ReglagesCarte';
import { StatusOverlay } from './components/StatusOverlay';
import { Timeline } from './components/timeline/Timeline';
import { FULL_DAY } from './map/dayNight';
import { corseNight } from './utils/sun';
import { parseIso } from './utils/time';
import { FiltreChat } from './courant/FiltreChat';
import { PanneauCourant } from './courant/PanneauCourant';
import type { ContexteCarte } from './courant/moteur';
import { useThrottledValue } from './hooks/useThrottledValue';
import { type MapContextMenu, MapView } from './map/MapView';
import { useTerrain3D } from './map/terrain/useTerrain3D';
import { ID_PICTOS } from './map/layers/pictosLayer';
import { createTooltip } from './map/tooltip';
import { useDemAvailability } from './map/useDemAvailability';
import { useMeteo } from './meteo/useMeteo';
import { useMeteoLayers } from './meteo/useMeteoLayers';
import { useNetworkLayers } from './map/useNetworkLayers';
import { useUiStore } from './store/uiStore';
import {
  type SimNetwork,
  fromNetwork,
  groupeParDefaut,
  groupesAGenerer,
  namesOf,
  posteLePlusProche,
  simulatedState,
  toNetwork,
} from './simulation/model';
import { useCoutLignes } from './simulation/coutLignes';
import { SimulationBar } from './simulation/SimulationBar';
import { simulationCsv } from './simulation/exportCsv';
import { horodatage, telecharger } from './utils/telecharger';
import { SimulationMenu } from './simulation/SimulationMenu';
import {
  chargerReseauSimule,
  reinitialiserSimulation,
  useEnregistrementSimulation,
} from './simulation/persistance';
import { type SimCible, type SimSelection, useSimulationStore } from './simulation/store';
import { ALWAYS_ON_TOP } from './map/terrain/terrain3d';
import type { LigneFeature } from './types/api';
import { splitNetwork } from './utils/network';
import { ligneLabel, nameStationFeatures, stationLabel } from './utils/placeNames';
import { rafalesDemain } from './utils/rafales';

/** Pendant un glisser sur la timeline, au plus une requête d'état réseau toutes les 80 ms. */
const STATE_THROTTLE_MS = 80;
/** En simulation 3D, recalcul des altitudes du réseau modifié au plus toutes les 400 ms. */
const TERRAIN_THROTTLE_MS = 400;
/** Place occupée par les widgets de gauche et par le panneau Courant (largeur + marges, px),
 *  pour que la carte cadre l'île dans l'espace resté libre. Voir --widgets-largeur et
 *  --courant-largeur dans styles/app.css. */
const WIDGETS_INSET_PX = 280 + 16;
const COURANT_INSET_PX = 360 + 16;

/**
 * Mise en page immersive : l'en-tête (titre, avertissement, boutons des panneaux), puis la carte
 * en plein écran. Les widgets flottent au-dessus : vue, fond, couches, légende et état des lignes
 * à gauche ; timeline en bas ; assistant Courant (qui pilote la carte) à droite.
 */
export function App() {
  const config = useUiConfig(useUiStore((s) => s.daltonisme));
  const network = useNetwork();
  const range = useTimelineRange();

  // Fond de carte et vue 2D / 3D.
  const { offline } = useDemAvailability();
  const baseMap = useUiStore((s) => s.baseMap);
  const viewMode = useUiStore((s) => s.viewMode);
  const exaggeration = useUiStore((s) => s.exaggeration);

  // Date de la timeline et état du réseau à cette date.
  const datetime = useUiStore((s) => s.datetime);
  const setDatetime = useUiStore((s) => s.setDatetime);
  const queriedDatetime = useThrottledValue(datetime, STATE_THROTTLE_MS);

  // Cycle jour / nuit : obscurité du fond de carte à la date affichée.
  const dayNightOn = useUiStore((s) => s.dayNight);
  const dayNightLevel = useMemo(
    () => (dayNightOn && datetime ? corseNight(parseIso(datetime)) : FULL_DAY),
    [dayNightOn, datetime],
  );
  const realState = useNetworkState(queriedDatetime);

  // Date initiale : début de l'historique, dès que la période est connue.
  useEffect(() => {
    if (range.data && datetime === null) setDatetime(range.data.histo.debut);
  }, [range.data, datetime, setDatetime]);

  const realSplit = useMemo(
    () => (network.data ? splitNetwork(network.data) : null),
    [network.data],
  );
  // Noms lisibles des postes (commune la plus proche), les identifiants étant anonymisés.
  const realNames = useMemo(() => nameStationFeatures(realSplit?.postes ?? []), [realSplit]);

  // Mode simulation : le réseau affiché est la copie modifiée localement, son état recalculé.
  useEnregistrementSimulation();
  const simActive = useSimulationStore((s) => s.active);
  const simReseau = useSimulationStore((s) => s.reseau);
  const simulation = simActive && simReseau ? simReseau : null;
  const networkData = useMemo(
    () => (simulation ? toNetwork(simulation) : network.data),
    [simulation, network.data],
  );
  // Altitudes en 3D, recalculées sur le réseau affiché (simulé compris) au plus toutes les
  // TERRAIN_THROTTLE_MS pendant un glisser.
  const terrainNetwork = useThrottledValue(networkData, TERRAIN_THROTTLE_MS);
  const terrain = useTerrain3D(terrainNetwork, offline ?? false);
  const names = useMemo(
    () => (simulation ? namesOf(simulation, realNames) : realNames),
    [simulation, realNames],
  );
  const stateData = useMemo(
    () => (simulation ? simulatedState(simulation, realState.data) : realState.data),
    [simulation, realState.data],
  );
  const split = useMemo(() => (networkData ? splitNetwork(networkData) : null), [networkData]);
  const lignes = useMemo(() => split?.lignes ?? [], [split]);

  // Rafales prévues demain, chargées seulement quand les lignes sont colorées par le vent.
  const colorMode = useUiStore((s) => s.colorMode);
  const rafalesGrille = useRafalesGrille(colorMode === 'vent');
  const rafales = useMemo(
    () =>
      rafalesGrille.data
        ? rafalesDemain(rafalesGrille.data, VARIABLE_RAFALES, lignes).rafales
        : null,
    [rafalesGrille.data, lignes],
  );
  const rafalesAffichees = colorMode === 'vent' ? rafales : null;

  // Données transmises à Courant au moment d'une question.
  // L'œil de l'en-tête masque widgets, chat et contrôles de carte ; la timeline reste.
  const masquee = useUiStore((s) => s.interfaceMasquee);
  // Le chat reste accessible quand l'interface est masquée (son bouton reste dans le bandeau).
  const courantOpen = useUiStore((s) => s.courantOpen);
  // Les widgets de gauche sont toujours là, sauf interface masquée (œil).
  const widgetsOpen = !masquee;
  const contexte = useMemo<ContexteCarte | null>(
    () =>
      config.data && split
        ? { config: config.data, lignes, postes: split.postes, names, state: stateData }
        : null,
    [config.data, split, lignes, names, stateData],
  );
  const { layers: reseauLayers, apparition } = useNetworkLayers(
    networkData,
    config.data,
    stateData,
    names,
    offline ?? false,
    terrain.value,
    rafalesAffichees,
    simulation ? simulation.groupes : null,
  );
  // Météo à l'heure du panneau Météo : fond et icônes en 2D, orages et vent animés en 3D,
  // panneaux danger près des lignes et postes HTB exposés au vent violent.
  const meteo = useMeteo();
  const reseauMeteo = useMemo(
    () => (split ? { lignes: split.lignes, postes: split.postes, names } : null),
    [split, names],
  );
  const meteoLayers = useMeteoLayers(
    meteo.grille.data,
    meteo.t,
    config.data?.meteo,
    meteo.actif,
    viewMode === '3d',
    terrain.value ? exaggeration : 1,
    terrain.value !== null,
    reseauMeteo,
  );
  const layers = useMemo(
    () => [...meteoLayers.dessous, ...reseauLayers, ...meteoLayers.dessus],
    [meteoLayers, reseauLayers],
  );
  // Coût de construction estimé des lignes simulées (backend), affiché au survol d'une ligne.
  const coutsLignes = useCoutLignes(simulation);
  const getTooltip = useMemo(() => {
    const tooltip = createTooltip(config.data, stateData, names, rafalesAffichees, coutsLignes);
    // Pas d'infobulle pendant un menu ou un outil de simulation : elle masquerait la carte.
    return (info: PickingInfo) => {
      const sim = useSimulationStore.getState();
      return sim.menu || sim.outil.kind !== 'aucun' ? null : tooltip(info);
    };
  }, [config.data, stateData, names, rafalesAffichees, coutsLignes]);
  // Clic sur une ligne de la carte : sélection (ou désélection) ; clic dans le vide : désélection.
  // En simulation, le clic sert aussi à poser le poste déplacé ou à choisir le poste à relier.
  const selectLigne = useUiStore((s) => s.selectLigne);
  const onPick = useCallback(
    ({ object, layer }: PickingInfo) => {
      // Simulation : le clic (outils, sélection) est traité par `onMapClick`.
      if (useSimulationStore.getState().active) return;
      // Un clic sur un pictogramme sélectionne la ligne, comme un clic sur son tracé.
      const surLigne = layer?.id === 'lignes' || layer?.id === ID_PICTOS;
      const id = surLigne ? (object as LigneFeature).properties.id : null;
      selectLigne(id !== null && id === useUiStore.getState().selectedLigne ? null : id);
    },
    [selectLigne],
  );

  // Entrée en simulation : plan technique (le satellite reste au choix) et vue à plat.
  const setBaseMap = useUiStore((s) => s.setBaseMap);
  // Groupes électrogènes réels, copiés dans la simulation à côté des groupes fictifs.
  const groupesReels = useGroupesElectrogenes().data;
  const basculerSimulation = useMemo(() => {
    if (!network.data) return undefined;
    const reel = network.data;
    return async () => {
      const sim = useSimulationStore.getState();
      if (sim.active) {
        sim.quitter();
        return;
      }
      // Première entrée depuis le chargement de la page : on reprend le réseau simulé enregistré.
      const enregistre = sim.reseau ? null : await chargerReseauSimule();
      setBaseMap('technique');
      selectLigne(null);
      useSimulationStore
        .getState()
        .entrer(() => enregistre ?? fromNetwork(reel, realNames, groupesReels));
    };
  }, [network.data, realNames, groupesReels, setBaseMap, selectLigne]);
  // Réinitialiser : la base de simulation redevient une copie du réseau réel (réseau HTB et
  // groupes électrogènes), relu au backend.
  const reinitialiser = useCallback(async () => {
    const [reel, groupes] = await Promise.all([
      queryClient
        .fetchQuery({
          queryKey: queryKeys.network,
          queryFn: ({ signal }) => api.getNetwork(signal),
          staleTime: 0,
        })
        .catch(() => network.data),
      queryClient
        .fetchQuery({
          queryKey: queryKeys.groupesElectrogenes,
          queryFn: ({ signal }) => api.getGroupesElectrogenes(signal),
          staleTime: 0,
        })
        .catch(() => groupesReels),
    ]);
    if (reel) await reinitialiserSimulation(fromNetwork(reel, realNames, groupes));
  }, [network.data, realNames, groupesReels]);

  // Export CSV du réseau simulé (postes, lignes, alimentation recalculée).
  const exporterSimulation = useCallback(() => {
    const reseau = useSimulationStore.getState().reseau;
    if (!reseau) return;
    // BOM : Excel lit alors correctement les accents.
    const csv = new Blob(['\uFEFF', simulationCsv(reseau, stateData)], {
      type: 'text/csv;charset=utf-8',
    });
    telecharger(csv, `simulation-reseau_${horodatage(stateData?.datetime)}.csv`);
  }, [stateData]);

  // Groupes électrogènes fictifs près des postes non alimentés ou à risque N-1.
  const genererGroupes = useCallback(() => {
    const sim = useSimulationStore.getState();
    if (!sim.reseau || !stateData) return;
    const n = sim.ajouterGroupes(groupesAGenerer(sim.reseau, stateData));
    const s = n > 1 ? 's' : '';
    sim.notifier(n === 0 ? 'Aucun poste à secourir' : `${n} groupe${s} fictif${s} ajouté${s}`);
  }, [stateData]);

  // Clic droit en mode normal : seule la consignation d'une ligne est proposée (la carte,
  // elle, n'est pas modifiable hors simulation).
  const [menuConsignation, setMenuConsignation] = useState<{
    x: number;
    y: number;
    ligne: string;
  } | null>(null);
  const fermerMenuConsignation = useCallback(() => setMenuConsignation(null), []);
  const onContextMenuNormal = useCallback(({ x, y, ligne }: MapContextMenu) => {
    setMenuConsignation(ligne ? { x, y, ligne } : null);
  }, []);
  const ligneConsignee = useMemo(
    () =>
      menuConsignation
        ? lignes.find((f) => f.properties.id === menuConsignation.ligne)?.properties
        : undefined,
    [lignes, menuConsignation],
  );

  // Clic droit en simulation : menu d'édition du réseau.
  const onContextMenu = useCallback(({ x, y, lngLat, poste, ligne, groupe }: MapContextMenu) => {
    const sim = useSimulationStore.getState();
    if (sim.outil.kind !== 'aucun') return;
    const cible: SimCible = groupe
      ? { kind: 'groupe', id: groupe }
      : poste
        ? { kind: 'poste', id: poste }
        : ligne
          ? { kind: 'ligne', id: ligne }
          : { kind: 'carte', lngLat };
    sim.ouvrirMenu({ x, y, cible });
  }, []);
  // Clic pendant un outil : on pose le poste déplacé, ou on relie au poste cliqué.
  const onMapClick = useCallback(
    ({
      lngLat,
      poste,
      cible: vise,
    }: {
      lngLat: [number, number];
      poste: string | null;
      cible: { kind: 'poste' | 'groupe' | 'ligne'; id: string } | null;
    }) => {
      const sim = useSimulationStore.getState();
      if (sim.outil.kind === 'aucun') {
        // Sans outil : sélection du poste, du groupe ou de la ligne (Retour arrière : supprimer).
        // Un second clic sur le même élément, ou un clic dans le vide, désélectionne.
        const ui = useUiStore.getState();
        const cible: SimSelection | null =
          vise && vise.kind !== 'ligne' ? { kind: vise.kind, id: vise.id } : null;
        const ligne = vise?.kind === 'ligne' ? vise.id : null;
        sim.selectionner(cible);
        ui.selectLigne(ligne);
        return;
      }
      // L'état d'avant le déplacement a été mémorisé au choix de l'outil.
      if (sim.outil.kind === 'deplacer') sim.deplacerPoste(sim.outil.id, lngLat, false);
      else if (sim.outil.kind === 'deplacerGroupe') sim.deplacerGroupe(sim.outil.id, lngLat, false);
      else if (sim.outil.kind === 'relier' && poste) sim.ajouterLigne(sim.outil.depuis, poste);
      else return;
      sim.setOutil({ kind: 'aucun' });
      sim.setCurseur(null);
    },
    [],
  );
  // Glisser-déposer d'un poste au clic gauche maintenu : une seule étape d'historique.
  const onPosteDrag = useCallback((id: string, lngLat: [number, number], debut: boolean) => {
    const sim = useSimulationStore.getState();
    if (debut) sim.memoriser();
    sim.deplacerPoste(id, lngLat, false);
  }, []);
  // Souris : le poste déplacé la suit, la ligne en cours de tracé aussi.
  const outil = useSimulationStore((s) => s.outil);
  // Dernière position de la souris sur la carte (raccourci G : groupe posé sous la souris) et
  // poste survolé (raccourci L : relier).
  const sourisRef = useRef<[number, number] | null>(null);
  const posteSurvoleRef = useRef<string | null>(null);
  const onSurvolPoste = useCallback((id: string | null) => {
    posteSurvoleRef.current = id;
  }, []);
  const onPointerMove = useCallback((lngLat: [number, number] | null) => {
    sourisRef.current = lngLat;
    const sim = useSimulationStore.getState();
    if (sim.outil.kind === 'deplacer' && lngLat) sim.deplacerPoste(sim.outil.id, lngLat, false);
    else if (sim.outil.kind === 'deplacerGroupe' && lngLat)
      sim.deplacerGroupe(sim.outil.id, lngLat, false);
    else if (sim.outil.kind === 'relier') sim.setCurseur(lngLat);
  }, []);
  // Raccourci G : groupe électrogène fictif sous la souris, rattaché au poste le plus proche.
  const placerGroupe = useCallback(() => {
    const sim = useSimulationStore.getState();
    const lngLat = sourisRef.current;
    if (!sim.reseau) return;
    if (!lngLat) {
      sim.notifier('Placez la souris sur la carte, puis appuyez sur G');
      return;
    }
    const poste = posteLePlusProche(sim.reseau, lngLat);
    sim.ajouterGroupe(groupeParDefaut(sim.nomGroupeParDefaut(), poste, lngLat));
    sim.notifier(`Groupe électrogène placé, rattaché à ${stationLabel(poste, names)}`);
  }, [names]);
  // Retour arrière ou Suppr : supprime le poste, le groupe ou la ligne sélectionné(e).
  const supprimerSelection = useCallback(() => {
    const sim = useSimulationStore.getState();
    const reseau = sim.reseau;
    if (!reseau) return;
    const sel = sim.selection;
    if (sel?.kind === 'poste' && reseau.postes.some((p) => p.id === sel.id)) {
      sim.supprimerPoste(sel.id);
      sim.notifier(`Poste « ${stationLabel(sel.id, names)} » supprimé`);
    } else if (sel?.kind === 'groupe') {
      const groupe = reseau.groupes.find((g) => g.id === sel.id);
      if (!groupe) return;
      sim.supprimerGroupe(sel.id);
      sim.notifier(`Groupe « ${groupe.nom} » supprimé`);
    } else {
      const ligne = useUiStore.getState().selectedLigne;
      const l = ligne ? reseau.lignes.find((x) => x.id === ligne) : undefined;
      if (!l) {
        sim.notifier('Cliquez sur un poste, un groupe ou une ligne pour le sélectionner');
        return;
      }
      sim.supprimerLigne(l.id);
      useUiStore.getState().selectLigne(null);
      sim.notifier(`Ligne ${ligneLabel(l.posteA, l.posteB, names)} supprimée`);
    }
    sim.selectionner(null);
  }, [names]);
  // Raccourci M : déplacer le poste ou le groupe sélectionné (à défaut, le poste survolé).
  const deplacerAuClavier = useCallback(() => {
    const sim = useSimulationStore.getState();
    const reseau = sim.reseau;
    if (!reseau || sim.outil.kind !== 'aucun') return;
    const sel =
      sim.selection ??
      (posteSurvoleRef.current ? { kind: 'poste' as const, id: posteSurvoleRef.current } : null);
    const poste = sel?.kind === 'poste' ? reseau.postes.find((p) => p.id === sel.id) : undefined;
    const groupe = sel?.kind === 'groupe' ? reseau.groupes.find((g) => g.id === sel.id) : undefined;
    if (!poste && !groupe) {
      sim.notifier('Sélectionnez un poste ou un groupe, puis appuyez sur M');
      return;
    }
    sim.memoriser(); // le déplacement entier compte pour une étape d'historique
    if (poste) sim.setOutil({ kind: 'deplacer', id: poste.id, depuis: [poste.lon, poste.lat] });
    else if (groupe) sim.setOutil({ kind: 'deplacerGroupe', id: groupe.id });
    // Le poste ou le groupe saute tout de suite sous la souris.
    const souris = sourisRef.current;
    if (souris && poste) sim.deplacerPoste(poste.id, souris, false);
    else if (souris && groupe) sim.deplacerGroupe(groupe.id, souris, false);
  }, []);
  // Appui sur un poste : sélection (même s'il est ensuite glissé).
  const onPosteAppui = useCallback((id: string) => {
    const sim = useSimulationStore.getState();
    if (sim.outil.kind !== 'aucun') return;
    sim.selectionner({ kind: 'poste', id });
    useUiStore.getState().selectLigne(null);
  }, []);
  // Raccourci P : nouveau poste sous la souris (nom par défaut, modifiable au clic droit).
  const placerPoste = useCallback(() => {
    const sim = useSimulationStore.getState();
    const lngLat = sourisRef.current;
    if (!sim.reseau || sim.outil.kind !== 'aucun') return;
    if (!lngLat) {
      sim.notifier('Placez la souris sur la carte, puis appuyez sur P');
      return;
    }
    const nom = sim.nomParDefaut();
    sim.ajouterPoste({ name: nom, lon: lngLat[0], lat: lngLat[1], is_source: false });
    sim.notifier(`Poste « ${nom} » placé`);
  }, []);
  // Raccourci L : sur un poste, commence une ligne depuis ce poste ; pendant le tracé, sur un
  // autre poste, la termine (L sur le poste de départ l'abandonne).
  const relierAuClavier = useCallback(() => {
    const sim = useSimulationStore.getState();
    const poste = posteSurvoleRef.current;
    if (sim.outil.kind === 'relier') {
      if (!poste) {
        sim.notifier('Placez la souris sur le poste à relier, puis appuyez sur L');
        return;
      }
      if (poste !== sim.outil.depuis && !sim.ajouterLigne(sim.outil.depuis, poste)) {
        sim.notifier('Ces deux postes sont déjà reliés');
        return;
      }
      sim.setOutil({ kind: 'aucun' });
      sim.setCurseur(null);
      return;
    }
    if (sim.outil.kind !== 'aucun') return;
    if (!poste) {
      sim.notifier('Placez la souris sur un poste, puis appuyez sur L');
      return;
    }
    sim.setOutil({ kind: 'relier', depuis: poste });
    sim.setCurseur(sourisRef.current);
  }, []);
  // Clavier en simulation. Échap : ferme le menu, ou abandonne le déplacement (le poste revient)
  // ou le tracé. Ctrl+Z : annuler ; Ctrl+Y ou Ctrl+Maj+Z : rétablir (hors champs de saisie).
  // G : placer un groupe électrogène sous la souris ; Maj+G : générer les groupes de secours.
  // L : relier le poste survolé à un autre poste ; P : placer un poste sous la souris.
  // Retour arrière / Suppr : supprimer la sélection.
  useEffect(() => {
    if (!simActive) return;
    const onKey = (e: KeyboardEvent) => {
      const sim = useSimulationStore.getState();
      if (e.key === 'Escape') {
        if (sim.menu) sim.fermerMenu();
        else if (sim.outil.kind === 'aucun') sim.selectionner(null);
        else if (sim.outil.kind === 'deplacer' || sim.outil.kind === 'deplacerGroupe')
          sim.abandonnerGeste();
        if (sim.outil.kind !== 'aucun') sim.setOutil({ kind: 'aucun' });
        return;
      }
      if (sim.menu) return;
      if (champDeSaisie(e.target)) return;
      const touche = e.key.toLowerCase();
      const seule = !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) && !e.repeat;
      if (seule && (e.key === 'Backspace' || e.key === 'Delete')) {
        if (sim.outil.kind === 'aucun') supprimerSelection();
        e.preventDefault();
        return;
      }
      if (seule && (touche === 'l' || touche === 'p' || touche === 'm')) {
        if (touche === 'l') relierAuClavier();
        else if (touche === 'm') deplacerAuClavier();
        else placerPoste();
        e.preventDefault();
        return;
      }
      if (!(e.ctrlKey || e.metaKey || e.altKey) && touche === 'g' && !e.repeat) {
        if (sim.outil.kind !== 'aucun') return;
        if (e.shiftKey) genererGroupes();
        else placerGroupe();
        e.preventDefault();
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      if (touche === 'z' && !e.shiftKey) sim.annuler();
      else if (touche === 'y' || (touche === 'z' && e.shiftKey)) sim.retablir();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    simActive,
    genererGroupes,
    placerGroupe,
    placerPoste,
    relierAuClavier,
    deplacerAuClavier,
    supprimerSelection,
  ]);
  // Aperçu de la ligne en cours de tracé, du poste de départ à la souris.
  const curseur = useSimulationStore((s) => s.curseur);
  const menu = useSimulationStore((s) => s.menu);
  const selection = useSimulationStore((s) => s.selection);
  const layersAffichees = useMemo(() => {
    if (!simulation) return layers;
    const anneau = anneauSelection(simulation, selection, viewMode === '3d');
    const avecSelection = anneau ? [...layers, anneau] : layers;
    if (outil.kind !== 'relier' || !curseur) return avecSelection;
    const depart = simulation.postes.find((p) => p.id === outil.depuis);
    if (!depart) return avecSelection;
    return [
      ...avecSelection,
      new LineLayer<{ from: [number, number]; to: [number, number] }>({
        id: 'sim-trace',
        data: [{ from: [depart.lon, depart.lat], to: curseur }],
        getSourcePosition: (d) => d.from,
        getTargetPosition: (d) => d.to,
        getColor: [255, 179, 0, 230],
        getWidth: 2.5,
        widthUnits: 'pixels',
      }),
    ];
  }, [layers, simulation, outil, curseur, selection, viewMode]);

  const failed = config.error ?? network.error;
  const loading = config.isPending || network.isPending;

  return (
    <div className="app">
      <AppHeader
        offlineMap={offline ?? false}
        simulation={simActive}
        onSimulation={basculerSimulation}
        onExporter={simActive ? exporterSimulation : undefined}
      />
      <main
        className="map-area"
        data-simulation={simActive || undefined}
        data-outil={simActive && outil.kind !== 'aucun' ? outil.kind : undefined}
        data-widgets={widgetsOpen || undefined}
        data-courant={courantOpen || undefined}
        data-masquee={masquee || undefined}
      >
        {/* La carte attend le test du relief pour démarrer directement sur le bon fond. */}
        {offline !== undefined && (
          <MapView
            layers={layersAffichees}
            // L'apparition en toile ne se rejoue pas à chaque modification de la simulation.
            apparition={simActive ? null : apparition}
            baseMap={baseMap}
            offline={offline}
            viewMode={viewMode}
            exaggeration={exaggeration}
            getTooltip={getTooltip}
            onPick={onPick}
            insets={{
              left: widgetsOpen ? WIDGETS_INSET_PX : 0,
              right: courantOpen ? COURANT_INSET_PX : 0,
            }}
            dayNight={dayNightLevel}
            onContextMenu={simActive ? onContextMenu : onContextMenuNormal}
            onMapClick={simActive ? onMapClick : undefined}
            onPointerMove={simActive ? onPointerMove : undefined}
            onSurvolPoste={simActive ? onSurvolPoste : undefined}
            onPosteAppui={simActive ? onPosteAppui : undefined}
            editable={simActive}
            grille={simActive}
            onPosteDrag={simActive && outil.kind === 'aucun' ? onPosteDrag : undefined}
          />
        )}
        {failed ? (
          <StatusOverlay
            kind="error"
            message={`Impossible de charger le réseau : ${errorMessage(failed)}`}
            onRetry={() => {
              void config.refetch();
              void network.refetch();
            }}
          />
        ) : (
          loading && <StatusOverlay kind="loading" message="Chargement du réseau…" />
        )}
        {range.data && config.data && (
          <Timeline
            names={names}
            range={range.data}
            config={config.data}
            state={stateData}
            fetching={realState.isFetching}
            error={realState.error}
          />
        )}
        {widgetsOpen && (
          <aside className="sidebar" aria-label="Réglages et état du réseau">
            <LayerToggles />
            {config.data && (
              <LignesPanel config={config.data} lignes={lignes} names={names} state={stateData} />
            )}
            <ConsignationsPanel lignes={lignes} names={names} />
          </aside>
        )}
        {!masquee && <ReglagesCarte offline={offline ?? false} terrainLoading={terrain.loading} />}
        {simActive && (
          <SimulationBar
            onReinitialiser={reinitialiser}
            onQuitter={() => useSimulationStore.getState().quitter()}
          />
        )}
        {!simActive && menuConsignation && ligneConsignee && (
          <ConsignationMenu
            key={`${menuConsignation.ligne}-${menuConsignation.x}-${menuConsignation.y}`}
            x={menuConsignation.x}
            y={menuConsignation.y}
            ligneId={ligneConsignee.id}
            titre={`Consigner ${ligneLabel(ligneConsignee.poste_a, ligneConsignee.poste_b, names)}`}
            onFermer={fermerMenuConsignation}
          />
        )}
        {simActive && menu && (
          <SimulationMenu key={JSON.stringify(menu)} menu={menu} names={names} state={stateData} />
        )}
        {!masquee && <FiltreChat />}
        {!masquee && <AideCarte config={config.data} />}
        {courantOpen && <PanneauCourant contexte={contexte} />}
      </main>
    </div>
  );
}

/** Anneau jaune autour du poste ou du groupe sélectionné en simulation. */
function anneauSelection(sim: SimNetwork, selection: SimSelection | null, relief: boolean) {
  if (!selection) return null;
  let position: [number, number] | null = null;
  if (selection.kind === 'poste') {
    const p = sim.postes.find((x) => x.id === selection.id);
    if (p) position = [p.lon, p.lat];
  } else {
    const g = sim.groupes.find((x) => x.id === selection.id);
    if (g && g.lat != null && g.lon != null) position = [g.lon, g.lat];
  }
  if (!position) return null;
  return new ScatterplotLayer<[number, number]>({
    id: 'sim-selection',
    data: [position],
    getPosition: (d) => d,
    getRadius: selection.kind === 'poste' ? 13 : 10,
    radiusUnits: 'pixels',
    filled: false,
    stroked: true,
    getLineColor: [255, 179, 0, 255],
    getLineWidth: 3,
    lineWidthUnits: 'pixels',
    parameters: relief ? ALWAYS_ON_TOP : {},
  });
}

/** Champ où l'on tape du texte : les raccourcis clavier ne s'y appliquent pas. */
function champDeSaisie(cible: EventTarget | null): boolean {
  if (!(cible instanceof HTMLElement)) return false;
  if (cible.isContentEditable || cible.closest('textarea, select')) return true;
  const input = cible.closest('input');
  // Curseurs (timeline, relief), cases à cocher… ne prennent pas de texte.
  return input !== null && !['range', 'checkbox', 'radio', 'button'].includes(input.type);
}
