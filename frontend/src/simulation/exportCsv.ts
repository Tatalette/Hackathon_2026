/**
 * Export CSV du réseau simulé : un poste, une ligne ou un groupe électrogène par ligne du
 * fichier, avec l'état
 * d'alimentation recalculé. Séparateur « ; » et virgule décimale, pour Excel en français.
 */
import type { NetworkState } from '../types/api';
import { PREFIXE_GROUPE_FICTIF, type SimNetwork } from './model';

const COLONNES = [
  'type',
  'id',
  'nom',
  'latitude',
  'longitude',
  'poste_source',
  'statut_alimentation',
  'poste_a',
  'poste_b',
  'etat',
  'forcage',
  'puissance_kw',
  'carburant',
  'autonomie_h',
  'origine',
] as const;

type Ligne = Partial<Record<(typeof COLONNES)[number], string>>;

/** Échappe une valeur CSV (guillemets si elle contient « ; », « " » ou un retour à la ligne). */
function champ(v: string | undefined): string {
  const s = v ?? '';
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const nombre = (v: number) => v.toFixed(6).replace('.', ',');

export function simulationCsv(sim: SimNetwork, state: NetworkState | undefined): string {
  const statuts = new Map(state?.postes.map((p) => [p.id, p.statut]));
  const etats = new Map(state?.lignes.map((l) => [l.id, l.etat]));
  const noms = new Map(sim.postes.map((p) => [p.id, p.name]));
  const lignes: Ligne[] = [
    ...sim.postes.map((p): Ligne => ({
      type: 'poste',
      id: p.id,
      nom: p.name,
      latitude: nombre(p.lat),
      longitude: nombre(p.lon),
      poste_source: p.is_source ? 'oui' : 'non',
      statut_alimentation: statuts.get(p.id) ?? '',
      origine: p.id.startsWith('Sim') ? 'ajouté' : 'réseau réel',
    })),
    ...sim.lignes.map((l): Ligne => ({
      type: 'ligne',
      id: l.id,
      nom: `${noms.get(l.posteA) ?? l.posteA} – ${noms.get(l.posteB) ?? l.posteB}`,
      poste_a: l.posteA,
      poste_b: l.posteB,
      etat: etats.get(l.id) ?? 'disponible',
      forcage: l.horsService === null ? '' : l.horsService ? 'hors service' : 'en service',
      origine: l.origine ? 'réseau réel' : 'ajouté',
    })),
    ...sim.groupes.map((g): Ligne => ({
      type: 'groupe_electrogene',
      id: g.id,
      nom: g.nom,
      latitude: g.lat === null ? '' : nombre(g.lat),
      longitude: g.lon === null ? '' : nombre(g.lon),
      // Le poste HTB auquel le groupe est rattaché.
      poste_a: g.poste_htb_id,
      etat: g.etat,
      puissance_kw: String(g.puissance_kw),
      carburant: g.type_carburant,
      autonomie_h: String(g.autonomie_h),
      origine: g.id.startsWith(PREFIXE_GROUPE_FICTIF) ? 'fictif' : 'réseau réel',
    })),
  ];
  return [
    COLONNES.join(';'),
    ...lignes.map((l) => COLONNES.map((c) => champ(l[c])).join(';')),
  ].join('\r\n');
}
