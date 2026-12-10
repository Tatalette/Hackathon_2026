/**
 * Transformations de données réseau, sans logique d'analyse (celle-ci est dans le backend).
 */
import type { LigneFeature, LigneProperties, NetworkGeoJson, PosteFeature } from '../types/api';

export interface ParsedLigneId {
  posteA: string;
  posteB: string;
  circuit: LigneProperties['circuit'];
  /** Paire triée sans suffixe, identique pour les circuits A et B. */
  liaison: string;
}

/**
 * Découpe un identifiant de ligne `PosteA-PosteB[_A|_B]`.
 * @throws si l'identifiant ne respecte pas ce format.
 */
export function parseLigneId(id: string): ParsedLigneId {
  const match = /^([^-]+)-([^_]+?)(?:_([AB]))?$/.exec(id);
  if (!match?.[1] || !match[2]) {
    throw new Error(`Identifiant de ligne invalide : ${id}`);
  }
  const posteA = match[1];
  const posteB = match[2];
  const circuit = (match[3] as 'A' | 'B' | undefined) ?? null;
  const liaison = [posteA, posteB].sort().join('-');
  return { posteA, posteB, circuit, liaison };
}

export interface SplitNetwork {
  postes: PosteFeature[];
  lignes: LigneFeature[];
}

/** Sépare la FeatureCollection de `GET /network` en postes et lignes, typés. */
export function splitNetwork(network: NetworkGeoJson): SplitNetwork {
  const postes: PosteFeature[] = [];
  const lignes: LigneFeature[] = [];
  for (const feature of network.features) {
    if (feature.geometry.type === 'Point' && feature.properties.kind === 'poste') {
      postes.push(feature as PosteFeature);
    } else if (feature.geometry.type === 'LineString' && feature.properties.kind === 'ligne') {
      lignes.push(feature as LigneFeature);
    }
  }
  return { postes, lignes };
}
