/**
 * Hooks TanStack Query. Les données de référence (config, topologie) ne changent pas pendant
 * une session : elles sont mises en cache sans expiration.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback } from 'react';
import type {
  ChargesRequete,
  ConsignationIn,
  FenetreMeteo,
  IsoDateTime,
  SourceMeteo,
  UiConfig,
} from '../types/api';
import { type Daltonisme, adapterConfig } from '../utils/daltonisme';
import { VARIABLES_METEO } from '../meteo/grille';
import { api } from './endpoints';

export const queryKeys = {
  uiConfig: ['config', 'ui'] as const,
  network: ['network'] as const,
  timelineRange: ['timeline', 'range'] as const,
  networkState: (datetime: IsoDateTime | null) => ['network', 'state', datetime] as const,
  /** `reseau` : signature du réseau simulé (`null` : réseau réel). */
  chargesLignes: (datetime: IsoDateTime | null, reseau: string | null) =>
    ['network', 'charges', datetime, reseau] as const,
  rafales: ['meteo', 'grille', 'prevision', 'wind_gusts_10m'] as const,
  meteo: (source: SourceMeteo, fenetre: FenetreMeteo | null) =>
    ['meteo', 'grille', source, 'toutes', fenetre?.debut ?? null] as const,
  meteoPlage: ['meteo', 'plage'] as const,
  htaGeometrie: ['hta', 'geometrie'] as const,
  groupesElectrogenes: ['hta', 'groupes-electrogenes'] as const,
};

/** Rafales prévues (km/h) : utilisé par la carte et par l'assistant Courant. */
export const VARIABLE_RAFALES = 'wind_gusts_10m';
/** La prévision est recalculée côté serveur toutes les heures environ. */
const PREVISION_STALE_MS = 30 * 60 * 1000;

export const rafalesQuery = queryOptions({
  queryKey: queryKeys.rafales,
  queryFn: ({ signal }) => api.getMeteoGrille('prevision', [VARIABLE_RAFALES], signal),
  staleTime: PREVISION_STALE_MS,
});

/** Grille des rafales, chargée seulement quand elle sert (`enabled`). */
export function useRafalesGrille(enabled: boolean) {
  return useQuery({ ...rafalesQuery, enabled });
}

/** Configuration de l'interface, aux couleurs du mode daltonien demandé. */
export function useUiConfig(daltonisme: Daltonisme = 'aucun') {
  const select = useCallback((c: UiConfig) => adapterConfig(c, daltonisme), [daltonisme]);
  return useQuery({
    queryKey: queryKeys.uiConfig,
    queryFn: ({ signal }) => api.getUiConfig(signal),
    staleTime: Infinity,
    select,
  });
}

export function useNetwork() {
  return useQuery({
    queryKey: queryKeys.network,
    queryFn: ({ signal }) => api.getNetwork(signal),
    staleTime: Infinity,
  });
}

/**
 * Jours (AAAA-MM-JJ) à signaler dans le choix du jour : `consignes` (consignation planifiée ou
 * saisie, en rouge) et `indisponibles` (une ligne hors service sans consignation, en orange).
 */
export function useJoursConsignes() {
  return useQuery({
    queryKey: ['timeline', 'consignations'],
    queryFn: ({ signal }) => api.getJoursConsignes(signal),
    staleTime: Infinity,
    select: (d) => ({ consignes: new Set(d.jours), indisponibles: new Set(d.indisponibles ?? []) }),
  });
}

/** Consignations de lignes saisies par l'utilisateur. */
export function useConsignations() {
  return useQuery({
    queryKey: ['consignations'],
    queryFn: ({ signal }) => api.getConsignations(signal),
    staleTime: Infinity,
  });
}

/**
 * Création / suppression d'une consignation. L'état réseau (gardé indéfiniment en cache) et les
 * jours colorés de la timeline en dépendent : on les invalide pour les recharger.
 */
function useInvaliderConsignations() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['consignations'] }),
      client.invalidateQueries({ queryKey: ['network', 'state'] }),
      client.invalidateQueries({ queryKey: ['timeline', 'consignations'] }),
    ]);
}

export function useCreerConsignation() {
  const invalider = useInvaliderConsignations();
  return useMutation({
    mutationFn: (body: ConsignationIn) => api.creerConsignation(body),
    onSuccess: invalider,
  });
}

export function useSupprimerConsignation() {
  const invalider = useInvaliderConsignations();
  return useMutation({
    mutationFn: (id: number) => api.supprimerConsignation(id),
    onSuccess: invalider,
  });
}

export function useTimelineRange() {
  return useQuery({
    queryKey: queryKeys.timelineRange,
    queryFn: ({ signal }) => api.getTimelineRange(signal),
    staleTime: Infinity,
  });
}

/**
 * État du réseau à une date-heure. Les séries sont figées : une date déjà vue n'est jamais
 * redemandée. Pendant le chargement d'une nouvelle date, l'état précédent reste affiché
 * (`keepPreviousData`) pour éviter que la carte ne clignote quand on fait glisser la timeline.
 */
export function useNetworkState(datetime: IsoDateTime | null) {
  return useQuery({
    queryKey: queryKeys.networkState(datetime),
    queryFn: ({ signal }) => api.getNetworkState(datetime as IsoDateTime, signal),
    enabled: datetime !== null,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}

/** Heures des orages et vents violents d'une source météo (ici : le scénario d'orage). */
export function useMeteoTrajectoires(source: SourceMeteo, enabled: boolean) {
  return useQuery({
    queryKey: ['meteo', 'trajectoires', source] as const,
    queryFn: ({ signal }) => api.getMeteoTrajectoires(source, signal),
    enabled,
    staleTime: 10 * 60_000,
  });
}

/**
 * Charge des lignes (flux DC) et déclenchements en cascade à une date-heure, sur le réseau réel
 * ou sur le réseau du mode simulation (`reseau`). Recalculée à chaque date et à chaque ligne
 * coupée, rétablie, ajoutée ou supprimée ; la charge précédente reste affichée pendant le calcul.
 */
export function useChargesLignes(
  datetime: IsoDateTime | null,
  reseau: ChargesRequete['reseau'] | null,
) {
  const signature = reseau ? JSON.stringify(reseau) : null;
  return useQuery({
    queryKey: queryKeys.chargesLignes(datetime, signature),
    queryFn: ({ signal }) =>
      api.getChargesLignes(
        { datetime: datetime as IsoDateTime, ...(reseau ? { reseau } : {}) },
        signal,
      ),
    enabled: datetime !== null,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    // Date hors des séries ou paramètres absents : on garde la couleur par état, sans réessayer.
    retry: false,
  });
}

/**
 * Grille météo complète (vent, rafales, direction, pluie, CAPE, code temps) pour l'affichage
 * météo de la carte. Prévision : la fenêtre de quelques jours autour de l'heure consultée (la
 * précédente reste affichée pendant le chargement de la suivante). Le scénario est recalculé à
 * partir de l'heure courante : même durée de cache.
 */
export function useMeteoGrille(
  source: SourceMeteo,
  enabled: boolean,
  fenetre: FenetreMeteo | null = null,
) {
  return useQuery({
    queryKey: queryKeys.meteo(source, fenetre),
    queryFn: ({ signal }) => api.getMeteoGrille(source, [...VARIABLES_METEO], signal, fenetre),
    enabled,
    staleTime: PREVISION_STALE_MS,
    placeholderData: keepPreviousData,
  });
}

/** Période couverte par la météo enregistrée côté serveur (m-3 → j+5). */
export function useMeteoPlage(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.meteoPlage,
    queryFn: ({ signal }) => api.getMeteoPlage(signal),
    enabled,
    staleTime: PREVISION_STALE_MS,
  });
}

export function useHtaGeometrie() {
  return useQuery({
    queryKey: queryKeys.htaGeometrie,
    queryFn: ({ signal }) => api.getHtaGeometrie(signal),
    staleTime: Infinity,
  });
}

export function useGroupesElectrogenes() {
  return useQuery({
    queryKey: queryKeys.groupesElectrogenes,
    queryFn: ({ signal }) => api.getGroupesElectrogenes(signal),
    staleTime: 5 * 60 * 1000,
  });
}
