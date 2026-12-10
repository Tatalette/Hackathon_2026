import type { LigneFeature, NetworkGeoJson, PosteFeature } from '../../../types/api';
import { parseLigneId } from '../../../utils/network';
import { MOCK_LIGNES } from './lignes';
import { MOCK_POSTES } from './postes';

/** Construit la réponse de `GET /network` à partir des tables factices. */
export function buildMockNetwork(): NetworkGeoJson {
  const coords = new Map(MOCK_POSTES.map((p) => [p.id, [p.lon, p.lat] as [number, number]]));

  const postes: PosteFeature[] = MOCK_POSTES.map((p) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    properties: {
      kind: 'poste',
      id: p.id,
      is_source: p.is_source ?? false,
      coord_approx: false,
      has_conso: true,
    },
  }));

  const lignes: LigneFeature[] = MOCK_LIGNES.map((id) => {
    const { posteA, posteB, circuit, liaison } = parseLigneId(id);
    const a = coords.get(posteA);
    const b = coords.get(posteB);
    if (!a || !b) throw new Error(`Mock incohérent : poste inconnu dans ${id}`);
    return {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [a, b] },
      properties: {
        kind: 'ligne',
        id,
        poste_a: posteA,
        poste_b: posteB,
        circuit,
        liaison,
        tension_kv: 90,
        offset_index: circuit === 'A' ? -1 : circuit === 'B' ? 1 : 0,
      },
    };
  });

  return { type: 'FeatureCollection', features: [...postes, ...lignes] };
}
