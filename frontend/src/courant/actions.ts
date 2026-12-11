/**
 * Exécution des actions de simulation demandées par le chatbot.
 *
 * Tout passe par le store Zustand de simulation, qui persiste dans simulation.db
 * via PUT /simulation/reseau. Aucune clé API n'est exposée, aucune base réelle
 * n'est modifiée.
 */
import { queryClient } from '../api/queryClient';
import { queryKeys, useGroupesElectrogenes } from '../api/queries';
import { api } from '../api/endpoints';
import {
  fromNetwork,
  groupeParDefaut,
  groupesAGenerer,
  posteLePlusProche,
} from '../simulation/model';
import { chargerReseauSimule, reinitialiserSimulation } from '../simulation/persistance';
import { useSimulationStore } from '../simulation/store';
import { useUiStore } from '../store/uiStore';
import { nameStationFeatures } from '../utils/placeNames';
import { splitNetwork } from '../utils/network';
import { COMMUNES_CORSE } from '../utils/placeNames';
import type { ActionSimulation } from './moteur/spec';
import type { NetworkGeoJson, NetworkState } from '../types/api';

const CENTRE_CORSE: [number, number] = [9.1, 42.15];
const MARGE_ZOOM = 0.08;

function cadrerSur(...points: { lon: number; lat: number }[]) {
  if (points.length === 0) return;
  let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
  for (const p of points) {
    if (p.lon < lonMin) lonMin = p.lon;
    if (p.lon > lonMax) lonMax = p.lon;
    if (p.lat < latMin) latMin = p.lat;
    if (p.lat > latMax) latMax = p.lat;
  }
  useUiStore.getState().focusOn([
    [lonMin - MARGE_ZOOM, latMin - MARGE_ZOOM],
    [lonMax + MARGE_ZOOM, latMax + MARGE_ZOOM],
  ]);
}

async function chargerReseau(): Promise<NetworkGeoJson | null> {
  try {
    return await queryClient.fetchQuery({
      queryKey: queryKeys.network,
      queryFn: ({ signal }) => api.getNetwork(signal),
      staleTime: 60_000,
    });
  } catch {
    return null;
  }
}

async function entrerSimulation(): Promise<string> {
  const sim = useSimulationStore.getState();
  if (sim.active) return 'Le mode simulation est déjà actif.';

  const reseau = await chargerReseau();
  if (!reseau) return 'Impossible de charger le réseau pour la simulation.';

  const names = nameStationFeatures(splitNetwork(reseau).postes);
  const groupes = queryClient.getQueryData<ReturnType<typeof useGroupesElectrogenes>['data']>(
    queryKeys.groupesElectrogenes,
  );
  const enregistre = sim.reseau ? null : await chargerReseauSimule();
  useUiStore.getState().setBaseMap('technique');
  useUiStore.getState().selectLigne(null);
  useSimulationStore.getState().entrer(
    () => enregistre ?? fromNetwork(reseau, names, groupes ?? []),
  );
  return 'Mode simulation activé. Le réseau est maintenant modifiable.';
}

function quitterSimulation(): string {
  const sim = useSimulationStore.getState();
  if (!sim.active) return `Le mode simulation n'est pas actif.`;
  sim.quitter();
  return 'Simulation terminée, retour au réseau réel.';
}

function trouverPostePlusProche(
  postes: { id: string; name: string; lon: number; lat: number }[],
  lon: number,
  lat: number,
  exclure?: string,
): { id: string; name: string; lon: number; lat: number } | null {
  let meilleur: (typeof postes)[0] | null = null;
  let dist = Infinity;
  for (const p of postes) {
    if (p.id === exclure) continue;
    const d = (p.lon - lon) ** 2 + (p.lat - lat) ** 2;
    if (d < dist) {
      dist = d;
      meilleur = p;
    }
  }
  return meilleur;
}

async function ajouterPoste(entre?: [string, string]): Promise<string> {
  const sim = useSimulationStore.getState();
  if (!sim.active) {
    await entrerSimulation();
  }
  const store = useSimulationStore.getState();
  if (!store.reseau) return `Impossible d'ajouter un poste : aucun réseau chargé.`;

  if (entre) {
    const [nomA, nomB] = entre;
    const postes = store.reseau.postes;

    const communeA = COMMUNES_CORSE.find((c) => c.name === nomA);
    const communeB = COMMUNES_CORSE.find((c) => c.name === nomB);

    if (!communeA && !communeB) {
      return `Communes ${nomA} et ${nomB} introuvables.`;
    }

    const refA = communeA
      ? trouverPostePlusProche(postes, communeA.lon, communeA.lat)
      : postes[0];
    const refB = communeB
      ? trouverPostePlusProche(postes, communeB.lon, communeB.lat, refA?.id)
      : trouverPostePlusProche(postes, postes[0]?.lon ?? 0, postes[0]?.lat ?? 0, refA?.id);

    if (!refA || !refB) {
      return 'Pas assez de postes dans le réseau pour cette opération.';
    }

    if (refA.id === refB.id) {
      return `${nomA} et ${nomB} pointent vers le même poste (${refA.name}).`;
    }

    const lon = (refA.lon + refB.lon) / 2;
    const lat = (refA.lat + refB.lat) / 2;
    const nom = store.nomParDefaut();

    const id = store.ajouterPoste({ name: nom, lon, lat, is_source: false });
    store.ajouterLigne(id, refA.id);
    store.ajouterLigne(id, refB.id);
    store.notifier(`Poste « ${nom} » + 2 lignes`);
    cadrerSur(refA, { lon, lat }, refB);
    return `Poste « ${nom} » créé entre ${refA.name} et ${refB.name}, relié par deux lignes haute tension.`;
  }

  const nom = store.nomParDefaut();
  store.ajouterPoste({
    name: nom,
    lon: CENTRE_CORSE[0],
    lat: CENTRE_CORSE[1],
    is_source: false,
  });
  store.notifier(`Poste « ${nom} » ajouté`);
  cadrerSur({ lon: CENTRE_CORSE[0], lat: CENTRE_CORSE[1] });
  return `Poste « ${nom} » ajouté au centre de la carte. Déplacez-le où vous voulez avec la souris ou la touche M.`;
}

async function ajouterGroupe(): Promise<string> {
  const sim = useSimulationStore.getState();
  if (!sim.active) {
    await entrerSimulation();
  }
  const store = useSimulationStore.getState();
  if (!store.reseau) return `Impossible d'ajouter un groupe : aucun réseau chargé.`;

  const state = queryClient.getQueryData<NetworkState>(
    queryKeys.networkState(useUiStore.getState().datetime ?? ''),
  );
  if (state) {
    const n = store.ajouterGroupes(groupesAGenerer(store.reseau, state));
    if (n > 0) {
      store.notifier(`${n} groupe${n > 1 ? 's' : ''} électrogène${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''}`);
      return `${n} groupe${n > 1 ? 's' : ''} électrogène${n > 1 ? 's' : ''} de secours ajouté${n > 1 ? 's' : ''} près des postes vulnérables.`;
    }
  }
  const nom = store.nomGroupeParDefaut();
  const poste = store.reseau.postes[0];
  if (!poste) return 'Aucun poste disponible pour y rattacher un groupe.';
  store.ajouterGroupe(groupeParDefaut(nom, poste.id, [poste.lon, poste.lat]));
  store.notifier(`Groupe « ${nom} » ajouté`);
  cadrerSur(poste);
  return `Groupe électrogène « ${nom} » ajouté près de ${poste.name}.`;
}

async function ajouterLigne(cible?: string): Promise<string> {
  const sim = useSimulationStore.getState();
  if (!sim.active) {
    await entrerSimulation();
  }
  const store = useSimulationStore.getState();
  if (!store.reseau) return `Impossible d'ajouter une ligne : aucun réseau chargé.`;

  if (cible) {
    const postes = store.reseau.postes;
    const commune = COMMUNES_CORSE.find((c) => c.name === cible);
    const posteCible = commune
      ? trouverPostePlusProche(postes, commune.lon, commune.lat)
      : postes.find((p) => p.name.toLowerCase().includes(cible.toLowerCase()));
    if (!posteCible) return `Aucun poste trouvé près de ${cible}.`;

    const dernier = postes[postes.length - 1];
    if (!dernier || dernier.id === posteCible.id) {
      const autre = postes.find((p) => p.id !== posteCible.id);
      if (!autre) return 'Il faut au moins deux postes pour créer une ligne.';
      const ok = store.ajouterLigne(autre.id, posteCible.id);
      if (!ok) return `${autre.name} et ${posteCible.name} sont déjà reliés.`;
      store.notifier(`Ligne ${autre.name} ↔ ${posteCible.name}`);
      cadrerSur(autre, posteCible);
      return `Ligne créée entre ${autre.name} et ${posteCible.name}.`;
    }

    const ok = store.ajouterLigne(dernier.id, posteCible.id);
    if (!ok) return `${dernier.name} et ${posteCible.name} sont déjà reliés.`;
    store.notifier(`Ligne ${dernier.name} ↔ ${posteCible.name}`);
    cadrerSur(dernier, posteCible);
    return `Ligne créée entre ${dernier.name} et ${posteCible.name}.`;
  }

  return 'Pour tracer une ligne, survolez un poste et appuyez sur L, puis survolez le second poste et appuyez à nouveau sur L.';
}

async function reinitialiser(): Promise<string> {
  const sim = useSimulationStore.getState();
  if (!sim.active) return `Le mode simulation n'est pas actif.`;

  const reseau = await chargerReseau();
  if (!reseau) return 'Impossible de recharger le réseau.';
  const names = nameStationFeatures(splitNetwork(reseau).postes);
  const groupes = queryClient.getQueryData<ReturnType<typeof useGroupesElectrogenes>['data']>(
    queryKeys.groupesElectrogenes,
  );
  await reinitialiserSimulation(fromNetwork(reseau, names, groupes ?? []));
  return 'Simulation réinitialisée : le réseau simulé est redevenu une copie du réseau réel.';
}

export async function executerActionSimulation(action: ActionSimulation): Promise<string> {
  switch (action.kind) {
    case 'entrer': return entrerSimulation();
    case 'quitter': return quitterSimulation();
    case 'ajouter_poste': return ajouterPoste(action.entre);
    case 'ajouter_groupe': return ajouterGroupe();
    case 'ajouter_ligne': return ajouterLigne(action.cible);
    case 'reinitialiser': return reinitialiser();
  }
}
