/**
 * Mode simulation : copie locale et modifiable du réseau. Rien n'est envoyé au backend ;
 * le réseau réel reste intact et réapparaît en quittant la simulation.
 * Fonctions pures : passage réseau ⇄ modèle éditable, et état du réseau simulé.
 */
import type {
  LigneFeature,
  LigneState,
  NetworkGeoJson,
  NetworkState,
  PosteFeature,
} from '../types/api';
import { statutsPostes } from '../utils/alimentation';
import { parseLigneId, splitNetwork } from '../utils/network';
import type { StationNames } from '../utils/placeNames';

export interface SimPoste {
  id: string;
  name: string;
  lon: number;
  lat: number;
  is_source: boolean;
}

export interface SimLigne {
  id: string;
  posteA: string;
  posteB: string;
  /** `null` : suit la timeline ; `true` / `false` : forcée hors service / en service. */
  horsService: boolean | null;
  /** Propriétés d'origine d'une ligne du réseau réel (tension, circuit, décalage). */
  origine: LigneFeature['properties'] | null;
}

export interface SimNetwork {
  postes: SimPoste[];
  lignes: SimLigne[];
}

/** Copie éditable du réseau réel, avec les noms affichés. */
export function fromNetwork(network: NetworkGeoJson, names: StationNames): SimNetwork {
  const { postes, lignes } = splitNetwork(network);
  return {
    postes: postes.map((p) => ({
      id: p.properties.id,
      name: names.get(p.properties.id)?.name ?? p.properties.id,
      lon: p.geometry.coordinates[0] ?? 0,
      lat: p.geometry.coordinates[1] ?? 0,
      is_source: p.properties.is_source,
    })),
    lignes: lignes.map((l) => ({
      id: l.properties.id,
      posteA: l.properties.poste_a,
      posteB: l.properties.poste_b,
      horsService: null,
      origine: l.properties,
    })),
  };
}

/** Réseau GeoJSON du modèle simulé, au format servi par `GET /network`. */
export function toNetwork(sim: SimNetwork): NetworkGeoJson {
  const coords = new Map(sim.postes.map((p) => [p.id, [p.lon, p.lat] as [number, number]]));
  const postes: PosteFeature[] = sim.postes.map((p) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    properties: {
      kind: 'poste',
      id: p.id,
      is_source: p.is_source,
      coord_approx: false,
      has_conso: true,
    },
  }));
  const lignes: LigneFeature[] = sim.lignes.flatMap((l) => {
    const a = coords.get(l.posteA);
    const b = coords.get(l.posteB);
    if (!a || !b) return [];
    const { circuit, liaison } = parseLigneId(l.id);
    return [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [a, b] },
        properties: l.origine ?? {
          kind: 'ligne',
          id: l.id,
          poste_a: l.posteA,
          poste_b: l.posteB,
          circuit,
          liaison,
          tension_kv: 90,
          offset_index: 0,
        },
      },
    ];
  });
  return { type: 'FeatureCollection', features: [...postes, ...lignes] };
}

/** Noms affichés du réseau simulé (renommages et nouveaux postes compris). */
export function namesOf(sim: SimNetwork, base: StationNames): StationNames {
  return new Map(
    sim.postes.map((p) => {
      const original = base.get(p.id);
      return [p.id, { name: p.name, commune: original?.commune ?? p.name, distanceKm: 0 }];
    }),
  );
}

/**
 * État du réseau simulé à la date de la timeline : chaque ligne garde l'état réel du moment,
 * sauf si on l'a forcée ; les nouvelles lignes sont disponibles. L'alimentation des postes est
 * recalculée sur le réseau modifié.
 */
export function simulatedState(sim: SimNetwork, real: NetworkState | undefined): NetworkState {
  const reel = new Map(real?.lignes.map((l) => [l.id, l]));
  const lignes: LigneState[] = sim.lignes.map((l) => {
    const base = reel.get(l.id);
    if (l.horsService === null && base) return base;
    const off = l.horsService ?? false;
    return {
      id: l.id,
      etat: off ? 'indisponible' : 'disponible',
      origine: 'serie',
      transit_mw: null,
      contraintes: [],
    };
  });
  const disponibles = lignes.filter((l) => l.etat === 'disponible').map((l) => l.id);
  return {
    datetime: real?.datetime ?? '',
    source: real?.source ?? 'histo',
    lignes,
    postes: statutsPostes(sim.postes, disponibles),
  };
}

/** Identifiant libre pour un nouveau poste (sans « - » ni « _ », réservés aux lignes). */
export function nouvelIdPoste(sim: SimNetwork): string {
  const pris = new Set(sim.postes.map((p) => p.id));
  let n = 1;
  while (pris.has(`Sim${n}`)) n++;
  return `Sim${n}`;
}

/** Vrai si deux postes sont déjà reliés (quel que soit le circuit). */
export function sontRelies(sim: SimNetwork, a: string, b: string): boolean {
  return sim.lignes.some(
    (l) => (l.posteA === a && l.posteB === b) || (l.posteA === b && l.posteB === a),
  );
}
