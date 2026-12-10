/**
 * Noms lisibles des postes : la commune la plus proche de leurs coordonnées.
 *
 * Les données EDF sont anonymisées (`Poste10`…`Poste45`) et ne donnent aucun nom de lieu. On
 * affiche donc un nom **approché**, déduit uniquement de la position, à partir d'une table de
 * communes corses intégrée (aucun service externe interrogé). L'identifiant `PosteXX` reste la
 * référence pour le backend ; il est rappelé dans les infobulles.
 *
 * Coordonnées des communes : centre du village, approximatives (à ~1 km près), suffisantes pour
 * choisir la commune la plus proche.
 */
import type { PosteFeature } from '../types/api';

export interface Commune {
  name: string;
  lat: number;
  lon: number;
}

export const COMMUNES_CORSE: Commune[] = [
  // Cap Corse et région bastiaise
  { name: 'Rogliano', lat: 42.958, lon: 9.418 },
  { name: 'Luri', lat: 42.887, lon: 9.418 },
  { name: 'Pino', lat: 42.895, lon: 9.343 },
  { name: 'Canari', lat: 42.84, lon: 9.335 },
  { name: 'Nonza', lat: 42.786, lon: 9.344 },
  { name: 'Sisco', lat: 42.807, lon: 9.483 },
  { name: 'Brando', lat: 42.768, lon: 9.453 },
  { name: 'Santa-Maria-di-Lota', lat: 42.747, lon: 9.43 },
  { name: 'Bastia', lat: 42.697, lon: 9.451 },
  { name: 'Patrimonio', lat: 42.703, lon: 9.367 },
  { name: 'Saint-Florent', lat: 42.681, lon: 9.304 },
  { name: 'Furiani', lat: 42.658, lon: 9.416 },
  { name: 'Biguglia', lat: 42.627, lon: 9.42 },
  { name: 'Oletta', lat: 42.63, lon: 9.355 },
  { name: 'Olmeta-di-Tuda', lat: 42.607, lon: 9.347 },
  { name: 'Murato', lat: 42.58, lon: 9.333 },
  { name: 'Borgo', lat: 42.555, lon: 9.427 },
  { name: 'Lucciana', lat: 42.546, lon: 9.418 },
  { name: 'Vescovato', lat: 42.494, lon: 9.439 },
  { name: 'Venzolasca', lat: 42.488, lon: 9.454 },
  { name: 'Loreto-di-Casinca', lat: 42.453, lon: 9.43 },
  { name: 'Penta-di-Casinca', lat: 42.462, lon: 9.459 },
  { name: 'Folelli', lat: 42.448, lon: 9.507 },
  // Balagne
  { name: 'Calvi', lat: 42.568, lon: 8.757 },
  { name: 'Calenzana', lat: 42.508, lon: 8.855 },
  { name: "L'Île-Rousse", lat: 42.634, lon: 8.938 },
  { name: 'Belgodère', lat: 42.589, lon: 9.016 },
  { name: 'Galéria', lat: 42.411, lon: 8.649 },
  // Centre Corse
  { name: 'Lama', lat: 42.578, lon: 9.175 },
  { name: 'Pietralba', lat: 42.544, lon: 9.183 },
  { name: 'Ponte-Leccia', lat: 42.464, lon: 9.205 },
  { name: 'Morosaglia', lat: 42.436, lon: 9.3 },
  { name: 'Omessa', lat: 42.371, lon: 9.199 },
  { name: 'Francardo', lat: 42.37, lon: 9.172 },
  { name: 'Castirla', lat: 42.383, lon: 9.134 },
  { name: 'Corscia', lat: 42.354, lon: 9.047 },
  { name: 'Calacuccia', lat: 42.335, lon: 9.01 },
  { name: 'Corte', lat: 42.306, lon: 9.15 },
  { name: 'Venaco', lat: 42.231, lon: 9.174 },
  { name: 'Vivario', lat: 42.173, lon: 9.173 },
  { name: 'Vizzavona', lat: 42.125, lon: 9.13 },
  { name: 'Ghisoni', lat: 42.103, lon: 9.21 },
  { name: 'Lugo-di-Nazza', lat: 42.067, lon: 9.297 },
  { name: 'Bocognano', lat: 42.079, lon: 9.061 },
  { name: 'Bastelica', lat: 42.001, lon: 9.05 },
  { name: 'Zicavo', lat: 41.906, lon: 9.131 },
  // Plaine orientale
  { name: 'Cervione', lat: 42.331, lon: 9.492 },
  { name: 'Moriani-Plage', lat: 42.38, lon: 9.528 },
  { name: 'Linguizzetta', lat: 42.262, lon: 9.477 },
  { name: 'Tallone', lat: 42.21, lon: 9.4 },
  { name: 'Antisanti', lat: 42.163, lon: 9.35 },
  { name: 'Aléria', lat: 42.104, lon: 9.514 },
  { name: 'Ghisonaccia', lat: 42.016, lon: 9.405 },
  { name: 'Prunelli-di-Fiumorbo', lat: 42.005, lon: 9.325 },
  { name: 'Ventiseri', lat: 41.94, lon: 9.33 },
  { name: 'Travo', lat: 41.894, lon: 9.393 },
  { name: 'Solenzara', lat: 41.858, lon: 9.402 },
  // Région ajaccienne et Cinarca
  { name: 'Cargèse', lat: 42.135, lon: 8.596 },
  { name: 'Sagone', lat: 42.113, lon: 8.696 },
  { name: 'Vico', lat: 42.167, lon: 8.797 },
  { name: 'Afa', lat: 41.987, lon: 8.796 },
  { name: 'Alata', lat: 41.972, lon: 8.744 },
  { name: 'Mezzavia', lat: 41.952, lon: 8.769 },
  { name: 'Ajaccio', lat: 41.919, lon: 8.739 },
  { name: 'Vazzio', lat: 41.928, lon: 8.785 },
  { name: 'Bastelicaccia', lat: 41.926, lon: 8.83 },
  { name: 'Porticcio', lat: 41.889, lon: 8.808 },
  { name: 'Cauro', lat: 41.918, lon: 8.906 },
  { name: 'Ocana', lat: 41.944, lon: 8.944 },
  { name: 'Tolla', lat: 41.967, lon: 9.013 },
  { name: 'Santa-Maria-Siché', lat: 41.873, lon: 8.988 },
  { name: 'Pietrosella', lat: 41.835, lon: 8.84 },
  { name: 'Coti-Chiavari', lat: 41.77, lon: 8.77 },
  // Sud
  { name: 'Petreto-Bicchisano', lat: 41.786, lon: 8.979 },
  { name: 'Olmeto', lat: 41.718, lon: 8.918 },
  { name: 'Propriano', lat: 41.676, lon: 8.904 },
  { name: 'Sartène', lat: 41.622, lon: 8.975 },
  { name: 'Zonza', lat: 41.749, lon: 9.171 },
  { name: 'Levie', lat: 41.704, lon: 9.123 },
  { name: 'Sainte-Lucie-de-Porto-Vecchio', lat: 41.697, lon: 9.342 },
  { name: 'Lecci', lat: 41.68, lon: 9.32 },
  { name: 'Porto-Vecchio', lat: 41.591, lon: 9.279 },
  { name: 'Figari', lat: 41.494, lon: 9.131 },
  { name: 'Pianottoli-Caldarello', lat: 41.473, lon: 9.06 },
  { name: 'Bonifacio', lat: 41.387, lon: 9.159 },
];

/** Distance orthodromique en kilomètres. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

export interface StationName {
  /** Nom affiché : commune la plus proche, précisée si plusieurs postes la partagent. */
  name: string;
  commune: string;
  distanceKm: number;
}

/** Les quatre directions, pour distinguer deux postes rattachés à la même commune. */
function direction(dLat: number, dLon: number): string {
  // 1° de longitude ≈ 0,74° de latitude en km à la latitude de la Corse.
  const x = dLon * 0.74;
  if (Math.abs(x) >= Math.abs(dLat)) return x >= 0 ? 'Est' : 'Ouest';
  return dLat >= 0 ? 'Nord' : 'Sud';
}

/**
 * Nom de chaque poste. Si plusieurs postes ont la même commune la plus proche, on ajoute la
 * direction par rapport au village (« Ajaccio Est ») ; s'ils tombent dans la même direction
 * (postes quasi confondus), on les numérote dans l'ordre de leur identifiant.
 */
export function nameStations(
  postes: { id: string; lat: number; lon: number }[],
  communes: Commune[] = COMMUNES_CORSE,
): Map<string, StationName> {
  const nearest = postes.map((p) => {
    let best = communes[0];
    let bestKm = Infinity;
    for (const c of communes) {
      const km = distanceKm(p.lat, p.lon, c.lat, c.lon);
      if (km < bestKm) {
        best = c;
        bestKm = km;
      }
    }
    return { poste: p, commune: best, km: bestKm };
  });

  const byCommune = new Map<string, typeof nearest>();
  for (const n of nearest) {
    if (!n.commune) continue;
    const group = byCommune.get(n.commune.name) ?? [];
    group.push(n);
    byCommune.set(n.commune.name, group);
  }

  const names = new Map<string, StationName>();
  for (const [communeName, group] of byCommune) {
    const sorted = [...group].sort((a, b) =>
      a.poste.id.localeCompare(b.poste.id, 'fr', { numeric: true }),
    );
    const dirs = sorted.map((n) =>
      direction(n.poste.lat - (n.commune?.lat ?? 0), n.poste.lon - (n.commune?.lon ?? 0)),
    );
    sorted.forEach((n, i) => {
      let name = communeName;
      if (sorted.length > 1) {
        const dir = dirs[i] ?? '';
        const sameDir = dirs.filter((d) => d === dir).length;
        name =
          sameDir > 1
            ? `${communeName} ${dirs.slice(0, i + 1).filter((d) => d === dir).length}`
            : `${communeName} ${dir}`;
      }
      names.set(n.poste.id, { name, commune: communeName, distanceKm: n.km });
    });
  }
  return names;
}

/** Noms à partir des postes du GeoJSON `GET /network`. */
export function nameStationFeatures(postes: PosteFeature[]): Map<string, StationName> {
  return nameStations(
    postes.map((p) => ({
      id: p.properties.id,
      lon: p.geometry.coordinates[0] ?? 0,
      lat: p.geometry.coordinates[1] ?? 0,
    })),
  );
}

export type StationNames = Map<string, StationName>;

/** Nom affiché d'un poste ; à défaut, son identifiant. */
export function stationLabel(id: string, names: StationNames): string {
  return names.get(id)?.name ?? id;
}

/** Nom affiché d'une ligne : « Corte – Calacuccia » (le circuit A/B est affiché à part). */
export function ligneLabel(posteA: string, posteB: string, names: StationNames): string {
  return `${stationLabel(posteA, names)} – ${stationLabel(posteB, names)}`;
}
