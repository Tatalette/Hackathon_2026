import { describe, expect, it, vi } from 'vitest';
import { api } from '../api/endpoints';
import type { SimNetwork } from './model';
import { depuisApi, reinitialiserSimulation, versApi } from './persistance';
import { useSimulationStore } from './store';

describe('simulation : enregistrement dans la base de simulation', () => {
  it('passe du modèle éditable au format de l’API et retour sans perte', () => {
    const sim: SimNetwork = {
      postes: [
        { id: 'S', name: 'Source', lon: 9, lat: 42, is_source: true },
        { id: 'Sim1', name: 'Nouveau poste 1', lon: 9.2, lat: 42.1, is_source: false },
      ],
      lignes: [
        { id: 'S-Sim1', posteA: 'S', posteB: 'Sim1', horsService: true, origine: null },
        { id: 'Sim1-S', posteA: 'Sim1', posteB: 'S', horsService: null, origine: null },
      ],
      groupes: [
        {
          id: 'GESim1',
          nom: 'Groupe fictif 1',
          poste_htb_id: 'Sim1',
          puissance_kw: 1000,
          type_carburant: 'diesel',
          autonomie_h: 48,
          mobile: 1,
          etat: 'disponible',
          lat: 42.08,
          lon: 9.23,
        },
      ],
    };
    const api = versApi(sim);
    expect(api.lignes[0]).toEqual({
      id: 'S-Sim1',
      poste_a: 'S',
      poste_b: 'Sim1',
      hors_service: true,
      origine: null,
    });
    expect(depuisApi(api)).toEqual(sim);
  });
});

describe('simulation : réinitialisation', () => {
  it('remet la base de simulation en copie du réseau réel, sans attendre', async () => {
    const put = vi
      .spyOn(api, 'enregistrerSimulationReseau')
      .mockResolvedValue({ enregistre_le: '2026-12-10T23:30:00' });
    const reel: SimNetwork = {
      postes: [{ id: 'S', name: 'Source', lon: 9, lat: 42, is_source: true }],
      lignes: [],
      groupes: [],
    };
    const modifie: SimNetwork = {
      postes: [
        ...reel.postes,
        { id: 'Sim1', name: 'Nouveau poste 1', lon: 9.2, lat: 42.1, is_source: false },
      ],
      lignes: [],
      groupes: [],
    };
    useSimulationStore.getState().entrer(() => modifie);
    await reinitialiserSimulation(reel);
    expect(useSimulationStore.getState().reseau).toEqual(reel);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(versApi(reel));
    put.mockRestore();
  });
});
