import type { ConsignationIn, ConsignationSaisie } from '../../../types/api';
import { ApiError } from '../../errors';
import { MOCK_REFERENCE } from './reference';

/** Consignations saisies, gardées en mémoire le temps de la session (comme `simulation.db`). */
let saisies: ConsignationSaisie[] = [];
let prochainId = 1;

/** Ramène une date-heure ISO à l'heure pleine (règle du backend). */
function arrondir(iso: string): string {
  return `${iso.slice(0, 13)}:00:00`;
}

export function listerConsignationsMock(): ConsignationSaisie[] {
  return [...saisies].sort((a, b) => a.debut.localeCompare(b.debut) || a.id - b.id);
}

export function ajouterConsignationMock(body: ConsignationIn): ConsignationSaisie {
  if (!MOCK_REFERENCE.lignes.includes(body.ligne_id)) {
    throw new ApiError(404, 'ELEMENT_INCONNU', `Ligne inconnue : ${body.ligne_id}.`);
  }
  const debut = arrondir(body.debut);
  const fin = arrondir(body.fin);
  if (debut > fin) {
    throw new ApiError(422, 'PERIODE_INVALIDE', 'La fin de la consignation précède son début.');
  }
  const saisie: ConsignationSaisie = {
    id: prochainId++,
    ligne_id: body.ligne_id,
    debut,
    fin,
    motif: body.motif ?? '',
    cree_le: new Date().toISOString().slice(0, 19),
  };
  saisies.push(saisie);
  return saisie;
}

export function supprimerConsignationMock(id: number): void {
  const avant = saisies.length;
  saisies = saisies.filter((s) => s.id !== id);
  if (saisies.length === avant) {
    throw new ApiError(404, 'CONSIGNATION_INCONNUE', `Consignation inconnue : ${id}.`);
  }
}

/** Lignes consignées par une saisie à l'instant donné. */
export function lignesConsigneesMock(datetime: string): Set<string> {
  return new Set(
    saisies.filter((s) => s.debut <= datetime && datetime <= s.fin).map((s) => s.ligne_id),
  );
}

/** Épisodes saisis, au format des séries du mock : ligne → [[début, fin], …]. */
export function episodesSaisisMock(): Record<string, [string, string][]> {
  const parLigne: Record<string, [string, string][]> = {};
  for (const s of saisies) (parLigne[s.ligne_id] ??= []).push([s.debut, s.fin]);
  return parLigne;
}
