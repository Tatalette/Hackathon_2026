/**
 * Charge des lignes HTB (POST /network/charges) : transit recalculé par flux DC / capacité, avec
 * les lignes hors service du moment (ou celles du mode simulation). Une ligne critique est
 * déclenchée par le backend, en cascade.
 * - `appliquerCharges` reporte les charges dans l'état affiché : ligne déclenchée hors service
 *   (origine « surcharge »), postes isolés par la cascade non alimentés ;
 * - `couleurCharge` : jaune sous le début du dégradé, puis orange, rouge au seuil critique.
 */
import type { SimNetwork } from '../simulation/model';
import type { ChargesLignes, ChargesRequete, NetworkState, SeuilsCharge } from '../types/api';
import type { Rgba } from './color';

/** Réseau du mode simulation, tel que l'attend POST /network/charges. */
export function reseauPourCharges(sim: SimNetwork): NonNullable<ChargesRequete['reseau']> {
  return {
    postes: sim.postes.map(({ id, is_source }) => ({ id, is_source })),
    lignes: sim.lignes.map((l) => ({
      id: l.id,
      poste_a: l.posteA,
      poste_b: l.posteB,
      hors_service: l.horsService,
    })),
  };
}

/** État affiché, avec la charge de chaque ligne et les effets de la cascade de surcharges. */
export function appliquerCharges(
  state: NetworkState | undefined,
  charges: ChargesLignes | undefined,
): NetworkState | undefined {
  if (!state || !charges) return state;
  const parId = new Map(charges.lignes.map((c) => [c.id, c]));
  const coupes = new Set(charges.postes_coupes);
  return {
    ...state,
    seuils_charge: charges.seuils,
    lignes: state.lignes.map((l) => {
      const charge = parId.get(l.id);
      if (!charge) return l;
      if (charge.declenchee && l.etat === 'disponible')
        return { ...l, etat: 'indisponible', origine: 'surcharge', transit_mw: null, charge };
      return { ...l, charge };
    }),
    postes: coupes.size
      ? state.postes.map((p) =>
          coupes.has(p.id) ? { ...p, alimente: false, statut: 'non_alimente' } : p,
        )
      : state.postes,
  };
}

const melange = (a: Rgba, b: Rgba, t: number): Rgba =>
  a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * t)) as Rgba;

/**
 * Couleur d'une ligne en service selon sa charge : `debut` (jaune) jusqu'au début du dégradé,
 * puis `milieu` (orange) à mi-chemin et `fin` (rouge) au seuil critique.
 */
export function couleurCharge(
  taux: number,
  seuils: SeuilsCharge,
  [debut, milieu, fin]: [Rgba, Rgba, Rgba],
): Rgba {
  const etendue = seuils.critique - seuils.degrade_debut;
  if (taux <= seuils.degrade_debut || etendue <= 0) return taux >= seuils.critique ? fin : debut;
  const t = Math.min(1, (taux - seuils.degrade_debut) / etendue);
  return t < 0.5 ? melange(debut, milieu, t * 2) : melange(milieu, fin, (t - 0.5) * 2);
}
