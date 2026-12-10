/**
 * Coût de construction estimé des lignes du réseau simulé, calculé par le backend
 * (`POST /simulation/cout-lignes`) et affiché dans l'infobulle au survol d'une ligne.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../api/endpoints';
import { useThrottledValue } from '../hooks/useThrottledValue';
import type { CoutLigne, LigneCoutIn } from '../types/api';
import type { SimNetwork } from './model';

/** Pendant un glisser de poste, on ne redemande les coûts qu'au plus toutes les 400 ms. */
const THROTTLE_MS = 400;

/** Coûts par identifiant de ligne, et état de la requête (pour l'infobulle). */
export interface CoutsLignes {
  lignes: Map<string, CoutLigne>;
  statut: 'chargement' | 'ok' | 'erreur';
}

/** Lignes du réseau simulé avec la position de leurs deux postes (corps de la requête). */
export function lignesPourCout(sim: SimNetwork): LigneCoutIn[] {
  const postes = new Map(sim.postes.map((p) => [p.id, p]));
  const lignes: LigneCoutIn[] = [];
  for (const l of sim.lignes) {
    const a = postes.get(l.posteA);
    const b = postes.get(l.posteB);
    if (!a || !b) continue;
    lignes.push({
      id: l.id,
      poste_a: { lat: a.lat, lon: a.lon },
      poste_b: { lat: b.lat, lon: b.lon },
    });
  }
  return lignes;
}

/** Coûts des lignes du réseau simulé ; `null` hors simulation. */
export function useCoutLignes(sim: SimNetwork | null): CoutsLignes | null {
  const corps = useMemo(() => (sim ? lignesPourCout(sim) : null), [sim]);
  const demande = useThrottledValue(corps, THROTTLE_MS);
  const query = useQuery({
    queryKey: ['cout-lignes', demande],
    queryFn: ({ signal }) => api.coutLignes(demande ?? [], signal),
    enabled: demande !== null && demande.length > 0,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });
  const lignes = useMemo(
    () => new Map((query.data?.lignes ?? []).map((c) => [c.id, c])),
    [query.data],
  );
  if (!sim) return null;
  const statut = query.isError ? 'erreur' : query.data ? 'ok' : 'chargement';
  return { lignes, statut };
}

const NOMBRE = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Montant lisible : « 12,4 M€ », « 850 k€ ». */
export function formatEuros(eur: number): string {
  if (Math.abs(eur) >= 1e6) return `${NOMBRE.format(eur / 1e6)} M€`;
  if (Math.abs(eur) >= 1e3) return `${NOMBRE.format(Math.round(eur / 1e3))} k€`;
  return `${NOMBRE.format(eur)} €`;
}
