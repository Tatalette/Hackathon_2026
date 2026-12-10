/**
 * Enregistrement du mode simulation dans la base de simulation du backend (`data/simulation.db`) :
 * le réseau modifié est rechargé en revenant en simulation, même après un rechargement de la
 * page. La base réelle n'est jamais modifiée.
 */
import { useEffect } from 'react';
import { api } from '../api/endpoints';
import type { SimReseauApi } from '../types/api';
import type { SimNetwork } from './model';
import { useSimulationStore } from './store';

/** Délai entre la dernière modification et l'enregistrement. */
const DELAI_ENREGISTREMENT_MS = 600;

export function versApi(sim: SimNetwork): SimReseauApi {
  return {
    postes: sim.postes.map(({ id, name, lon, lat, is_source }) => ({
      id,
      name,
      lon,
      lat,
      is_source,
    })),
    lignes: sim.lignes.map((l) => ({
      id: l.id,
      poste_a: l.posteA,
      poste_b: l.posteB,
      hors_service: l.horsService,
      origine: l.origine,
    })),
    groupes: sim.groupes.map((g) => ({ ...g })),
  };
}

export function depuisApi(r: SimReseauApi): SimNetwork {
  return {
    postes: r.postes.map(({ id, name, lon, lat, is_source }) => ({
      id,
      name,
      lon,
      lat,
      is_source,
    })),
    lignes: r.lignes.map((l) => ({
      id: l.id,
      posteA: l.poste_a,
      posteB: l.poste_b,
      horsService: l.hors_service,
      origine: l.origine,
    })),
    // Enregistrement antérieur aux groupes électrogènes : aucun groupe.
    groupes: (r.groupes ?? []).map((g) => ({ ...g })),
  };
}

/** Réseau simulé enregistré ; `null` s'il n'y en a pas ou si le backend ne répond pas. */
export async function chargerReseauSimule(): Promise<SimNetwork | null> {
  try {
    const r = await api.getSimulationReseau();
    return r ? depuisApi(r) : null;
  } catch (e) {
    console.warn('Réseau simulé non relu :', e);
    return null;
  }
}

function enregistrer(sim: SimNetwork): Promise<void> {
  return api.enregistrerSimulationReseau(versApi(sim)).then(
    () => undefined,
    (e: unknown) => {
      console.warn('Réseau simulé non enregistré :', e);
    },
  );
}

/** Enregistrement différé en attente (une seule fois pour une rafale de modifications). */
let minuteur: ReturnType<typeof setTimeout> | undefined;
let enAttente: SimNetwork | null = null;

function vider(): void {
  clearTimeout(minuteur);
  if (enAttente) void enregistrer(enAttente);
  enAttente = null;
}

/**
 * Réinitialisation : la base de simulation redevient une copie du réseau réel `reel`, tout de
 * suite (sans attendre le délai d'enregistrement) ; le réseau simulé affiché aussi.
 */
export async function reinitialiserSimulation(reel: SimNetwork): Promise<void> {
  useSimulationStore.getState().reinitialiser(reel);
  clearTimeout(minuteur);
  enAttente = null;
  await enregistrer(reel);
}

/** Enregistre le réseau simulé à chaque modification faite en simulation (avec un court délai). */
export function useEnregistrementSimulation(): void {
  useEffect(() => {
    const desabonner = useSimulationStore.subscribe((etat, avant) => {
      if (etat.active && etat.reseau && etat.reseau !== avant.reseau && avant.active) {
        enAttente = etat.reseau;
        clearTimeout(minuteur);
        minuteur = setTimeout(vider, DELAI_ENREGISTREMENT_MS);
      }
      // En quittant la simulation, la dernière modification est enregistrée tout de suite.
      if (!etat.active && avant.active) vider();
    });
    return () => {
      desabonner();
      vider();
    };
  }, []);
}
