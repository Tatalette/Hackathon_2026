import { beforeEach, describe, expect, it } from 'vitest';
import { etatsDates, jourLocal, libelleDate, useComparaisonStore } from './store';

const D1 = '2025-03-12T14:00:00';
const D2 = '2027-01-05T08:00:00';

beforeEach(() => {
  useComparaisonStore.setState({
    etats: [
      { numero: 1, datetime: null },
      { numero: 2, datetime: null },
    ],
    actif: null,
    simulation: null,
    confirmations: {},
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

  it('première date posée au chargement : seulement dans un état actif encore sans date', () => {
    useComparaisonStore.setState({ actif: 1 });
    useComparaisonStore.getState().enregistrer(D1, true);
    expect(useComparaisonStore.getState().etats[0]?.datetime).toBe(D1);
    useComparaisonStore.getState().enregistrer(D2, true);
    expect(useComparaisonStore.getState().etats[0]?.datetime).toBe(D1);
  });

  it("supprime l'état actif, renumérote et active le précédent", () => {
    const s = useComparaisonStore.getState();
    s.ajouter();
    s.activer(1, D1);
    s.activer(3, D2);
    s.lierSimulation(3);
    s.activer(2, '2025-06-01T10:00:00');
    expect(useComparaisonStore.getState().supprimer()).toBe(D1);
    const apres = useComparaisonStore.getState();
    expect(apres.etats).toEqual([
      { numero: 1, datetime: D1 },
      { numero: 2, datetime: D2 },
    ]);
    expect(apres.actif).toBe(1);
    // L'état simulation (ancien 3) suit la renumérotation.
    expect(apres.simulation).toBe(2);
  });

  it("supprimer l'état simulation retire la simulation ; le dernier état reste", () => {
    const s = useComparaisonStore.getState();
    s.activer(1, D1);
    s.lierSimulation(1);
    s.supprimer();
    expect(useComparaisonStore.getState().simulation).toBeNull();
    expect(useComparaisonStore.getState().etats).toHaveLength(1);
    expect(useComparaisonStore.getState().supprimer()).toBeNull();
    expect(useComparaisonStore.getState().etats).toHaveLength(1);
  });

  it('réinitialise : états 1 (actif, à la date courante) et 2', () => {
    const s = useComparaisonStore.getState();
    s.ajouter();
    s.activer(3, D2);
    s.lierSimulation(3);
    s.reinitialiser(D1);
    const apres = useComparaisonStore.getState();
    expect(apres.etats).toEqual([
      { numero: 1, datetime: D1 },
      { numero: 2, datetime: null },
    ]);
    expect([apres.actif, apres.simulation]).toEqual([1, null]);
  });

  it("« ne plus demander » ne vaut que pour le jour du choix et pour l'action choisie", () => {
    const s = useComparaisonStore.getState();
    expect(s.doitConfirmer('supprimer', '2026-12-11')).toBe(true);
    s.nePlusDemander('supprimer', '2026-12-11');
    expect(s.doitConfirmer('supprimer', '2026-12-11')).toBe(false);
    expect(s.doitConfirmer('supprimer', '2026-12-12')).toBe(true);
    expect(s.doitConfirmer('reinitialiser', '2026-12-11')).toBe(true);
  });

  it('jour local', () => {
    expect(jourLocal(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('libellé de date', () => {
    expect(libelleDate(D1)).toBe('mer. 12/03/2025 14h00');
  });
});
