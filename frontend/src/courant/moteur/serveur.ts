/**
 * Moteur LLM côté serveur — PRÉPARÉ, NON ACTIVÉ.
 *
 * La question et des faits chiffrés partent vers `POST /courant/spec` (backend FastAPI), qui
 * interroge le LLM avec sa propre clé et renvoie l'intention et les textes, validés par un
 * schéma Pydantic. Le front revalide, puis calcule lui-même la liste et l'action sur la carte.
 * Activation : `VITE_COURANT_MOTEUR=serveur` (et `COURANT_LLM_ACTIF=true` côté backend).
 */
import { USE_MOCK } from '../../api/client';
import type { EtatLigne } from '../../types/api';
import { ligneLabel } from '../../utils/placeNames';
import type { ContexteCarte, DonneesVent } from './reponses';
import { type TexteLlm, validerTexteLlm } from './spec';

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const DELAI_MS = 20000;
const MAX_LISTE = 10;

/** Résumé chiffré envoyé au LLM : seule source des chiffres qu'il peut écrire. */
export interface Faits {
  date_etat: string | null;
  nb_postes: number;
  liaisons_par_tension_kv: Record<string, number>;
  hors_service: { nom: string; etat: string }[];
  seuils_rafales_kmh: { vigilance: number; critique: number };
  rafales_demain: { nom: string; kmh: number }[];
  communes_des_postes: string[];
}

export function calculerFaits(ctx: ContexteCarte, vent: DonneesVent | null): Faits {
  const liaisons: Record<string, Set<string>> = {};
  for (const l of ctx.lignes) {
    (liaisons[String(l.properties.tension_kv)] ??= new Set()).add(l.properties.liaison);
  }
  const etats = new Map<string, EtatLigne>(ctx.state?.lignes.map((l) => [l.id, l.etat]));
  const nom = (a: string, b: string) => ligneLabel(a, b, ctx.names);
  return {
    date_etat: ctx.state?.datetime ?? null,
    nb_postes: ctx.postes.length,
    liaisons_par_tension_kv: Object.fromEntries(
      Object.entries(liaisons).map(([kv, set]) => [kv, set.size]),
    ),
    hors_service: ctx.lignes
      .filter((l) => (etats.get(l.properties.id) ?? 'disponible') !== 'disponible')
      .slice(0, MAX_LISTE)
      .map((l) => ({
        nom: nom(l.properties.poste_a, l.properties.poste_b),
        etat: ctx.config.states[etats.get(l.properties.id) ?? 'disponible'].label,
      })),
    seuils_rafales_kmh: ctx.config.meteo.seuils.rafales_kmh,
    rafales_demain: vent
      ? ctx.lignes
          .filter((l) => vent.rafales.has(l.properties.id))
          .map((l) => ({
            nom: nom(l.properties.poste_a, l.properties.poste_b),
            kmh: vent.rafales.get(l.properties.id) ?? 0,
          }))
          .sort((a, b) => b.kmh - a.kmh)
          .slice(0, MAX_LISTE)
      : [],
    communes_des_postes: [...new Set([...ctx.names.values()].map((n) => n.commune))].sort(),
  };
}

export async function demanderAuServeur(
  question: string,
  faits: Faits,
  signal?: AbortSignal,
): Promise<TexteLlm> {
  if (USE_MOCK) throw new Error('Moteur serveur indisponible avec le mock.');
  const reponse = await fetch(`${API_URL}/courant/spec`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, faits }),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(DELAI_MS)])
      : AbortSignal.timeout(DELAI_MS),
  });
  if (!reponse.ok) throw new Error(`Moteur serveur : HTTP ${reponse.status}.`);
  return validerTexteLlm(await reponse.json());
}

/** Réponse enrichie par la base de données (endpoint /courant/ask). */
export interface ReponseBackend {
  intention: string;
  titre: string;
  reponse: string;
  relances: string[];
  lieu: string | null;
  donnees: Record<string, unknown>;
}

export async function demanderAvecBase(
  question: string,
  datetime: string,
  consignations: { type: string; id: string }[] = [],
  signal?: AbortSignal,
): Promise<ReponseBackend> {
  if (USE_MOCK) throw new Error('Moteur serveur indisponible avec le mock.');
  const reponse = await fetch(`${API_URL}/courant/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, datetime, consignations }),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
      : AbortSignal.timeout(30_000),
  });
  if (!reponse.ok) throw new Error(`Moteur serveur : HTTP ${reponse.status}.`);
  return (await reponse.json()) as ReponseBackend;
}
