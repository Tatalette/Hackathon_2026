/**
 * Une fonction par endpoint du backend. Aucune logique : seulement le chemin et le type de réponse.
 */
import type {
  ChargesLignes,
  ChargesRequete,
  ComparaisonExport,
  ConsignationIn,
  ConsignationSaisie,
  CoutLignesReponse,
  FenetreMeteo,
  GroupeElectrogene,
  LigneCoutIn,
  HtaGeoJson,
  IsoDateTime,
  MeteoGrille,
  MeteoPlage,
  NetworkGeoJson,
  NetworkState,
  SimReseauApi,
  SourceMeteo,
  TrajectoiresMeteo,
  TimelineRange,
  UiConfig,
} from '../types/api';
import { apiFichier, apiRequest } from './client';

export const api = {
  coutLignes: (lignes: LigneCoutIn[], signal?: AbortSignal) =>
    apiRequest<CoutLignesReponse>('/simulation/cout-lignes', {
      method: 'POST',
      body: { lignes },
      signal,
    }),
  getUiConfig: (signal?: AbortSignal) => apiRequest<UiConfig>('/config/ui', { signal }),
  getNetwork: (signal?: AbortSignal) => apiRequest<NetworkGeoJson>('/network', { signal }),
  getNetworkState: (datetime: IsoDateTime, signal?: AbortSignal) =>
    apiRequest<NetworkState>(`/network/state?datetime=${encodeURIComponent(datetime)}`, {
      signal,
    }),
  getTimelineRange: (signal?: AbortSignal) =>
    apiRequest<TimelineRange>('/timeline/range', { signal }),
  getJoursConsignes: (signal?: AbortSignal) =>
    apiRequest<{ jours: string[]; indisponibles?: string[] }>('/timeline/consignations', {
      signal,
    }),
  getMeteoGrille: (
    source: SourceMeteo,
    variables: string[],
    signal?: AbortSignal,
    fenetre?: FenetreMeteo | null,
  ) =>
    apiRequest<MeteoGrille>(
      `/meteo/grille?source=${source}&variables=${encodeURIComponent(variables.join(','))}` +
        (fenetre
          ? `&debut=${encodeURIComponent(fenetre.debut)}&fin=${encodeURIComponent(fenetre.fin)}`
          : ''),
      { signal },
    ),
  getMeteoPlage: (signal?: AbortSignal) => apiRequest<MeteoPlage>('/meteo/plage', { signal }),
  getMeteoTrajectoires: (source: SourceMeteo, signal?: AbortSignal) =>
    apiRequest<TrajectoiresMeteo>(`/meteo/trajectoires?source=${source}`, { signal }),
  getChargesLignes: (body: ChargesRequete, signal?: AbortSignal) =>
    apiRequest<ChargesLignes>('/network/charges', { method: 'POST', body, signal }),
  exporterComparaison: (body: ComparaisonExport) => apiFichier('/compare/export', body),
  getSimulationReseau: (signal?: AbortSignal) =>
    apiRequest<SimReseauApi | null>('/simulation/reseau', { signal }),
  enregistrerSimulationReseau: (body: SimReseauApi) =>
    apiRequest<{ enregistre_le: IsoDateTime }>('/simulation/reseau', { method: 'PUT', body }),
  getHtaGeometrie: (signal?: AbortSignal) =>
    apiRequest<HtaGeoJson>('/hta/geometrie', { signal }),
  getGroupesElectrogenes: (signal?: AbortSignal) =>
    apiRequest<GroupeElectrogene[]>('/hta/groupes-electrogenes', { signal }),
  creerGroupeElectrogene: (body: Omit<GroupeElectrogene, 'etat'> & { etat?: string }) =>
    apiRequest<GroupeElectrogene>('/hta/groupes-electrogenes', { method: 'POST', body }),
  supprimerGroupeElectrogene: (id: string) =>
    apiRequest<{ status: string }>(`/hta/groupes-electrogenes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  creerPosteHta: (body: { id: string; poste_htb_id: string; tension_kv?: number; puissance_mva: number; lat?: number | null; lon?: number | null }) =>
    apiRequest<Record<string, unknown>>('/hta/postes', { method: 'POST', body }),
  supprimerPosteHta: (id: string) =>
    apiRequest<{ status: string }>(`/hta/postes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  creerLigneHta: (body: { id: string; depart_id: string; origine: string; extremite: string; longueur_km: number; section_mm2: number; materiau: string; aerien: number; tension_kv?: number; capacite_mva: number; extremite_lat?: number | null; extremite_lon?: number | null }) =>
    apiRequest<Record<string, unknown>>('/hta/lignes', { method: 'POST', body }),
  supprimerLigneHta: (id: string) =>
    apiRequest<{ status: string }>(`/hta/lignes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getConsignations: (signal?: AbortSignal) =>
    apiRequest<ConsignationSaisie[]>('/consignations', { signal }),
  creerConsignation: (body: ConsignationIn) =>
    apiRequest<ConsignationSaisie>('/consignations', { method: 'POST', body }),
  supprimerConsignation: (id: number) =>
    apiRequest<undefined>(`/consignations/${id}`, { method: 'DELETE' }),
  courantAsk: (question: string, datetime: string, consignations: { type: string; id: string }[] = [], signal?: AbortSignal) =>
    apiRequest<{
      intention: string; titre: string; reponse: string; relances: string[];
      lieu: string | null; donnees: Record<string, unknown>;
    }>('/courant/ask', { method: 'POST', body: { question, datetime, consignations }, signal }),
};
