/**
 * Données de référence du mock.
 *
 * Si `reference.local.json` existe (généré depuis l'Excel EDF par `scripts/extract_reference.py`,
 * non versionné), le mock sert le vrai réseau et les vraies indisponibilités 2025 / 2027.
 * Sinon il retombe sur les tables factices et des indisponibilités synthétiques, pour que
 * la timeline reste démontrable sans le fichier source.
 */
import { MOCK_LIGNES } from './lignes';
import { type MockPoste, MOCK_POSTES } from './postes';

/** Épisode d'indisponibilité : heures de début et de fin **incluses** (hypothèse H5). */
export type Episode = [debut: string, fin: string];

export interface MockSerie {
  debut: string;
  fin: string;
  pas: string;
  /** Par identifiant de ligne ; une ligne absente est disponible toute la période. */
  indisponibilites: Record<string, Episode[]>;
}

export interface MockReference {
  postes: MockPoste[];
  lignes: string[];
  histo: MockSerie;
  prev: MockSerie;
  /** Vrai si les données viennent de l'Excel de référence. */
  fromExcel: boolean;
}

/** Postes sources par défaut tant que la vraie liste n'est pas connue (hypothèse H1). */
const DEFAULT_SOURCES = new Set(['Poste21', 'Poste27']);

type RawReference = Omit<MockReference, 'fromExcel'>;

// `import.meta.glob` renvoie un objet vide si le fichier n'existe pas : import facultatif.
const found = import.meta.glob<RawReference>('./reference.local.json', {
  eager: true,
  import: 'default',
});
const raw = Object.values(found)[0];

export const MOCK_REFERENCE: MockReference = raw
  ? {
      ...raw,
      postes: raw.postes.map((p) => ({ ...p, is_source: DEFAULT_SOURCES.has(p.id) })),
      fromExcel: true,
    }
  : {
      postes: MOCK_POSTES,
      lignes: MOCK_LIGNES,
      histo: syntheticSerie(2025, 1),
      prev: syntheticSerie(2027, 2),
      fromExcel: false,
    };

/** Générateur pseudo-aléatoire déterministe (mulberry32) : même jeu à chaque chargement. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function syntheticSerie(year: number, seed: number): MockSerie {
  const rand = prng(seed);
  const hour = 3_600_000;
  const start = Date.UTC(year, 0, 1);
  const hours = (Date.UTC(year + 1, 0, 1) - start) / hour;
  const iso = (h: number) => new Date(start + h * hour).toISOString().slice(0, 19);

  const indisponibilites: Record<string, Episode[]> = {};
  for (const id of MOCK_LIGNES) {
    const count = Math.floor(rand() * 4);
    const episodes: Episode[] = [];
    for (let i = 0; i < count; i += 1) {
      const debut = Math.floor(rand() * (hours - 300));
      const duree = 6 + Math.floor(rand() * 240);
      episodes.push([iso(debut), iso(debut + duree - 1)]);
    }
    if (episodes.length) indisponibilites[id] = episodes.sort((a, b) => a[0].localeCompare(b[0]));
  }
  return { debut: iso(0), fin: iso(hours - 1), pas: 'PT1H', indisponibilites };
}
