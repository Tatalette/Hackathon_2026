import { describe, expect, it } from 'vitest';
import { distanceKm, ligneLabel, nameStations, stationLabel } from './placeNames';

const COMMUNES = [
  { name: 'Corte', lat: 42.306, lon: 9.15 },
  { name: 'Ajaccio', lat: 41.919, lon: 8.739 },
];

describe('distanceKm', () => {
  it('donne la distance à vol d’oiseau entre Corte et Ajaccio (~55 km)', () => {
    const km = distanceKm(42.306, 9.15, 41.919, 8.739);
    expect(km).toBeGreaterThan(45);
    expect(km).toBeLessThan(60);
  });
});

describe('nameStations', () => {
  it('nomme chaque poste d’après la commune la plus proche', () => {
    const names = nameStations([{ id: 'Poste20', lat: 42.3, lon: 9.16 }], COMMUNES);
    expect(names.get('Poste20')).toMatchObject({ name: 'Corte', commune: 'Corte' });
  });

  it('précise la direction quand deux postes partagent une commune', () => {
    const names = nameStations(
      [
        { id: 'Poste10', lat: 41.93, lon: 8.756 },
        { id: 'Poste24', lat: 41.932, lon: 8.717 },
      ],
      COMMUNES,
    );
    expect(names.get('Poste10')?.name).toBe('Ajaccio Est');
    expect(names.get('Poste24')?.name).toBe('Ajaccio Ouest');
  });

  it('numérote des postes quasi confondus, dans l’ordre des identifiants', () => {
    const names = nameStations(
      [
        { id: 'Poste45', lat: 41.95, lon: 8.74 },
        { id: 'Poste39', lat: 41.951, lon: 8.741 },
      ],
      COMMUNES,
    );
    expect(names.get('Poste39')?.name).toBe('Ajaccio 1');
    expect(names.get('Poste45')?.name).toBe('Ajaccio 2');
  });

  it('libellés : repli sur l’identifiant si le poste est inconnu', () => {
    const names = nameStations([{ id: 'Poste20', lat: 42.3, lon: 9.16 }], COMMUNES);
    expect(stationLabel('Poste99', names)).toBe('Poste99');
    expect(ligneLabel('Poste20', 'Poste99', names)).toBe('Corte – Poste99');
  });
});
