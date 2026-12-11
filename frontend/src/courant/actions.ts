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
} from '../simulation/model';
import { chargerReseauSimule, reinitialiserSimulation } from '../simulation/persistance';
import { useSimulationStore } from '../simulation/store';
import { useUiStore } from '../store/uiStore';
import { COMMUNES_CORSE, nameStationFeatures } from '../utils/placeNames';
import { splitNetwork } from '../utils/network';
import { boundsOf } from '../utils/geo';
import { chargerTerre } from '../map/terre';
import { formatEuros, lignesPourCout } from '../simulation/coutLignes';
import { RAYON_COMMUNE_KM, chercherEmplacement, distanceKm } from '../simulation/posteOptimal';
import type { ActionSimulation, ReponseCourant } from './moteur/spec';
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

const enumerer = (noms: string[]): string =>
  noms.length < 2 ? (noms[0] ?? '') : `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}`;

/**
 * Place un poste là où il protège des postes fragiles pour le moins cher, et le relie au réseau.
 * Les montants viennent des hypothèses du backend. Ctrl+Z annule le tout en une fois.
 */
export async function ajouterPosteOptimal(
  cible?: string,
  signal?: AbortSignal,
): Promise<ReponseCourant> {
  const repondre = (titre: string, reponse: string, suite: Partial<ReponseCourant> = {}) => ({
    intention: 'simulation' as const,
    titre,
    reponse,
    relances: ['Ajoute un poste au meilleur coût', 'Quitte la simulation'],
    carte: null,
    ...suite,
  });
  const ECHEC = 'Aucun poste ajouté';
  await entrerSimulation();
  const { reseau } = useSimulationStore.getState();
  if (!reseau) return repondre(ECHEC, 'Le réseau n’a pas pu être chargé.');
  const [{ hypotheses }, terre] = await Promise.all([
    api.coutLignes([], signal),
    chargerTerre(),
  ]);
  if (signal?.aborted) throw new DOMException('Arrêté', 'AbortError');

  const commune = COMMUNES_CORSE.find((c) => c.name === cible) ?? null;
  const e = chercherEmplacement(reseau, hypotheses, terre.estTerre, commune);
  if (!e) {
    return repondre(
      ECHEC,
      commune
        ? `Dans un rayon de ${RAYON_COMMUNE_KM} km autour de ${commune.name}, aucun nouveau poste ne rendrait le réseau plus sûr.`
        : 'Aucun nouveau poste ne rendrait le réseau plus sûr : la dépense serait inutile.',
    );
  }

  const store = useSimulationStore.getState();
  const nom = store.nomParDefaut();
  const id = store.ajouterPosteRelie(
    { name: nom, lon: e.lon, lat: e.lat, is_source: false },
    e.voisins,
  );
  store.notifier(`Poste « ${nom} » ajouté au meilleur coût`);

  const apres = useSimulationStore.getState().reseau ?? reseau;
  const nomDe = (p: string) => apres.postes.find((x) => x.id === p)?.name ?? p;
  // Coûts affichés : ceux du backend, les mêmes que dans l'infobulle de chaque ligne.
  const nouvelles = new Set(e.voisins.map((v) => `${id}-${v}`));
  const couts = await api
    .coutLignes(
      lignesPourCout(apres).filter((l) => nouvelles.has(l.id)),
      signal,
    )
    .then((r) => r.lignes)
    .catch(() => []);
  const total = couts.length
    ? couts.reduce((somme, c) => somme + c.cout_aerien_eur, 0)
    : e.coutEur;
  const [proche] = [...COMMUNES_CORSE].sort((a, b) => distanceKm(a, e) - distanceKm(b, e));
  const n = e.securises.length;
  const d = e.ligneDirecte;
  return repondre(
    'Poste au meilleur coût',
    `« ${nom} » est placé près de ${proche?.name ?? 'la zone'}, relié à ${enumerer(e.voisins.map(nomDe))}, pour ${formatEuros(total)}. ` +
      `${enumerer(e.securises.map(nomDe))} ${n > 1 ? 'résistent' : 'résiste'} maintenant à la perte d’une ligne.` +
      (d
        ? ` Moins cher encore, sans nouveau poste : une ligne ${nomDe(d.posteA)} – ${nomDe(d.posteB)} (${formatEuros(d.coutEur)}).`
        : ''),
    {
      liste: {
        titre: 'Lignes créées',
        elements: e.voisins.map((v) => {
          const cout = couts.find((c) => c.id === `${id}-${v}`);
          return {
            id: `${id}-${v}`,
            libelle: `${nom} – ${nomDe(v)}`,
            valeur: cout ? formatEuros(cout.cout_aerien_eur) : '',
          };
        }),
      },
      source: 'Coût estimé des lignes aériennes, hors bâtiment du poste. Ctrl+Z pour annuler.',
      carte: {
        couleurs: 'etat',
        surbrillance: [...nouvelles],
        cadrage: boundsOf([
          [e.lon, e.lat],
          ...apres.postes.filter((p) => e.voisins.includes(p.id)).map((p) => [p.lon, p.lat]),
        ]),
        filtre: null,
      },
    },
  );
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
    case 'ajouter_poste_optimal': return (await ajouterPosteOptimal(action.cible)).reponse;
    case 'ajouter_groupe': return ajouterGroupe();
    case 'ajouter_ligne': return ajouterLigne(action.cible);
    case 'reinitialiser': return reinitialiser();
  }
}
