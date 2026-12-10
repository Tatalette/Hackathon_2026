/**
 * Coût de construction estimé des lignes, même modèle et mêmes hypothèses que le backend
 * (`backend/core/cout_lignes.py`, section `cout_lignes` de `config.yaml`).
 */
import type { CoutLignesReponse, LigneCoutIn } from '../../../types/api';

const HYPOTHESES = {
  sinuosite: 1.2,
  aerien_eur_km: 700_000,
  souterrain_eur_km: 1_800_000,
  cellule_eur: 900_000,
};
const RAYON_TERRE_KM = 6371;

function distanceKm(a: LigneCoutIn['poste_a'], b: LigneCoutIn['poste_b']): number {
  const rad = Math.PI / 180;
  const p1 = a.lat * rad;
  const p2 = b.lat * rad;
  const dp = p2 - p1;
  const dl = (b.lon - a.lon) * rad;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * RAYON_TERRE_KM * Math.asin(Math.sqrt(h));
}

export function coutLignesMock(lignes: LigneCoutIn[]): CoutLignesReponse {
  const h = HYPOTHESES;
  return {
    hypotheses: h,
    lignes: lignes.map((l) => {
      const longueur = distanceKm(l.poste_a, l.poste_b) * h.sinuosite;
      const cellules = 2 * h.cellule_eur;
      return {
        id: l.id,
        longueur_km: Math.round(longueur * 100) / 100,
        cout_aerien_eur: Math.round(longueur * h.aerien_eur_km + cellules),
        cout_souterrain_eur: Math.round(longueur * h.souterrain_eur_km + cellules),
        cellules_eur: cellules,
      };
    }),
  };
}
