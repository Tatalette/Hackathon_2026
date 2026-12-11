import { beforeEach, describe, expect, it } from 'vitest';
import { etatsDates, libelleDate, useComparaisonStore } from './store';

const D1 = '2025-03-12T14:00:00';
const D2 = '2027-01-05T08:00:00';

beforeEach(() => {
  useComparaisonStore.setState({
    etats: [
      { numero: 1, datetime: null },
      { numero: 2, datetime: null },
    ],
    actif: null,
    suspendu: false,
  });
});

describe('états de comparaison', () => {
  it('ajoute les états 3, 4…', () => {
    const s = useComparaisonStore.getState();
    s.ajouter();
    s.ajouter();
    expect(useComparaisonStore.getState().etats.map((e) => e.numero)).toEqual([1, 2, 3, 4]);
  });

  it("un état sans date prend la date courante à l'activation", () => {
    const date = useComparaisonStore.getState().activer(1, D1);
    expect(date).toBe(D1);
    expect(useComparaisonStore.getState().etats[0]?.datetime).toBe(D1);
    expect(useComparaisonStore.getState().actif).toBe(1);
  });

  it("la timeline n'enregistre que dans l'état actif", () => {
    const s = useComparaisonStore.getState();
    s.activer(1, D1);
    s.activer(2, D1);
    s.enregistrer(D2);
    const [e1, e2] = useComparaisonStore.getState().etats;
    expect(e1?.datetime).toBe(D1);
    expect(e2?.datetime).toBe(D2);
  });

  it("revenir sur un état renvoie sa date, sans toucher l'autre", () => {
    const s = useComparaisonStore.getState();
    s.activer(1, D1);
    s.activer(2, D1);
    s.enregistrer(D2);
    expect(s.activer(1, D2)).toBe(D1);
    expect(useComparaisonStore.getState().etats[1]?.datetime).toBe(D2);
  });

  it("recliquer sur l'état actif le désactive : plus rien n'est enregistré", () => {
    const s = useComparaisonStore.getState();
    s.activer(1, D1);
    expect(s.activer(1, D1)).toBeNull();
    s.enregistrer(D2);
    expect(useComparaisonStore.getState().etats[0]?.datetime).toBe(D1);
  });

  it("rien n'est enregistré pendant un export d'images", () => {
    const s = useComparaisonStore.getState();
    s.activer(1, D1);
    s.suspendre(true);
    s.enregistrer(D2);
    expect(useComparaisonStore.getState().etats[0]?.datetime).toBe(D1);
  });

  it('seuls les états datés sont comparables', () => {
    useComparaisonStore.getState().activer(2, D2);
    expect(etatsDates(useComparaisonStore.getState().etats)).toEqual([{ numero: 2, datetime: D2 }]);
  });

  it('libellé de date', () => {
    expect(libelleDate(D1)).toBe('mer. 12/03/2025 14h00');
  });
});
