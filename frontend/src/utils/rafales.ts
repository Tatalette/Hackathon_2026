/**
 * Rafale maximale prévue sur chaque ligne, à partir de la grille météo du backend.
 * Fonctions pures, testées.
 */
import type { MeteoGrille } from '../types/api';

/** Date locale `AAAA-MM-JJ` du lendemain de `maintenant`. */
export function demain(maintenant: Date = new Date()): string {
  const d = new Date(maintenant);
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Maximum de chaque maille sur les instants du jour `jour` ; `null` si le jour n'est pas couvert. */
export function maxSurJour(grille: MeteoGrille, variable: string, jour: string): number[][] | null {
  const champ = grille.valeurs[variable];
  if (!champ) return null;
  let max: number[][] | null = null;
  grille.instants.forEach((instant, t) => {
    if (!instant.startsWith(jour)) return;
    const couche = champ[t];
    if (!couche) return;
    if (!max) {
      max = couche.map((ligne) => [...ligne]);
      return;
    }
    const m: number[][] = max;
    couche.forEach((ligne, i) =>
      ligne.forEach((v, j) => {
        const rang = m[i];
        if (rang && v > (rang[j] ?? -Infinity)) rang[j] = v;
      }),
    );
  });
  return max;
}

/** Indice de la maille la plus proche sur un axe régulier ; `null` si hors de la grille. */
function indice(axe: number[], valeur: number): number | null {
  const premier = axe[0];
  const second = axe[1];
  if (premier === undefined || second === undefined) return axe.length === 1 ? 0 : null;
  const pas = second - premier;
  const i = Math.round((valeur - premier) / pas);
  if (i < -1 || i > axe.length) return null; // plus d'une maille en dehors
  return Math.min(axe.length - 1, Math.max(0, i));
}

/** Distance entre deux points échantillonnés le long d'une ligne, en degrés (≈ 2 km). */
const PAS_ECHANTILLON_DEG = 0.02;

export interface LigneTrace {
  id: string;
  /** Coordonnées `[lon, lat]`. */
  coordinates: readonly (readonly number[])[];
}

/**
 * Rafale maximale (sur le jour `jour`) le long de chaque ligne : la ligne est échantillonnée
 * tous les ~2 km et chaque point prend la valeur de la maille la plus proche.
 * Les lignes hors de la grille n'apparaissent pas dans le résultat.
 */
export function rafalesParLigne(
  grille: MeteoGrille,
  variable: string,
  lignes: readonly LigneTrace[],
  jour: string,
): Map<string, number> {
  const max = maxSurJour(grille, variable, jour);
  const resultat = new Map<string, number>();
  if (!max) return resultat;

  const valeurEn = (lon: number, lat: number): number | null => {
    const i = indice(grille.lats, lat);
    const j = indice(grille.lons, lon);
    if (i === null || j === null) return null;
    return max[i]?.[j] ?? null;
  };

  for (const ligne of lignes) {
    let rafale = -Infinity;
    const points = ligne.coordinates;
    for (let k = 0; k < points.length; k++) {
      const [lon1 = NaN, lat1 = NaN] = points[k] ?? [];
      const [lon2, lat2] = points[k + 1] ?? [lon1, lat1];
      const lon2n = lon2 ?? lon1;
      const lat2n = lat2 ?? lat1;
      const pas = Math.max(
        1,
        Math.ceil(Math.hypot(lon2n - lon1, lat2n - lat1) / PAS_ECHANTILLON_DEG),
      );
      for (let s = 0; s <= pas; s++) {
        const v = valeurEn(lon1 + ((lon2n - lon1) * s) / pas, lat1 + ((lat2n - lat1) * s) / pas);
        if (v !== null && v > rafale) rafale = v;
      }
    }
    if (rafale > -Infinity) resultat.set(ligne.id, Math.round(rafale));
  }
  return resultat;
}

/** Rafale maximale prévue demain sur chaque ligne du réseau (km/h). */
export function rafalesDemain(
  grille: MeteoGrille,
  variable: string,
  lignes: readonly { properties: { id: string }; geometry: { coordinates: number[][] } }[],
  maintenant: Date = new Date(),
): { rafales: Map<string, number>; jour: string } {
  const jour = demain(maintenant);
  const traces = lignes.map((l) => ({ id: l.properties.id, coordinates: l.geometry.coordinates }));
  return { rafales: rafalesParLigne(grille, variable, traces, jour), jour };
}
