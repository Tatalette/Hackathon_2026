import { describe, expect, it } from 'vitest';
import type { ChargesLignes, NetworkState } from '../types/api';
import type { Rgba } from './color';
import { appliquerCharges, couleurCharge, reseauPourCharges } from './charges';

const SEUILS = { degrade_debut: 0.5, critique: 1 };
const JAUNE: Rgba = [255, 215, 0, 255];
const ORANGE: Rgba = [255, 140, 0, 255];
const ROUGE: Rgba = [255, 68, 68, 255];
const DEGRADE: [Rgba, Rgba, Rgba] = [JAUNE, ORANGE, ROUGE];

describe('couleur selon la charge', () => {
  it('jaune sous 50 %, orange à 75 %, rouge à 100 % et plus', () => {
    expect(couleurCharge(0.2, SEUILS, DEGRADE)).toEqual(JAUNE);
    expect(couleurCharge(0.5, SEUILS, DEGRADE)).toEqual(JAUNE);
    expect(couleurCharge(0.75, SEUILS, DEGRADE)).toEqual(ORANGE);
    expect(couleurCharge(1, SEUILS, DEGRADE)).toEqual(ROUGE);
    expect(couleurCharge(1.3, SEUILS, DEGRADE)).toEqual(ROUGE);
  });

  it('dégradé continu entre les étapes', () => {
    const [, vert] = couleurCharge(0.625, SEUILS, DEGRADE);
    expect(vert).toBeGreaterThan(ORANGE[1]);
    expect(vert).toBeLessThan(JAUNE[1]);
  });
});

const ETAT: NetworkState = {
  datetime: '2025-01-15T19:00:00',
  source: 'histo',
  lignes: [
    { id: 'S-A', etat: 'disponible', origine: 'serie', transit_mw: 30, contraintes: [] },
    { id: 'A-B', etat: 'disponible', origine: 'serie', transit_mw: 10, contraintes: [] },
    { id: 'S-B', etat: 'consigne', origine: 'evenement', transit_mw: null, contraintes: [] },
  ],
  postes: [
    { id: 'A', alimente: true, statut: 'alimente' },
    { id: 'B', alimente: true, statut: 'risque_n1' },
  ],
};

const CHARGES: ChargesLignes = {
  datetime: '2025-01-15T19:00:00',
  seuils: SEUILS,
  lignes: [
    { id: 'S-A', transit_mw: 0, capacite_mw: 50, taux: 1.2, declenchee: true },
    { id: 'A-B', transit_mw: 0, capacite_mw: 50, taux: 0, declenchee: false },
  ],
  declenchements: ['S-A'],
  postes_coupes: ['A', 'B'],
};

describe("charges appliquées à l'état affiché", () => {
  it('ligne déclenchée hors service (surcharge), postes coupés, charges jointes', () => {
    const etat = appliquerCharges(ETAT, CHARGES);
    const [sa, ab, sb] = etat?.lignes ?? [];
    expect(sa).toMatchObject({ etat: 'indisponible', origine: 'surcharge', transit_mw: null });
    expect(sa?.charge?.taux).toBe(1.2);
    expect(ab).toMatchObject({ etat: 'disponible', charge: { taux: 0 } });
    expect(sb).toBe(ETAT.lignes[2]);
    expect(etat?.postes.every((p) => p.statut === 'non_alimente' && !p.alimente)).toBe(true);
    expect(etat?.seuils_charge).toEqual(SEUILS);
  });

  it('sans charges : état inchangé', () => {
    expect(appliquerCharges(ETAT, undefined)).toBe(ETAT);
    expect(appliquerCharges(undefined, CHARGES)).toBeUndefined();
  });

  it('réseau simulé envoyé au backend', () => {
    const reseau = reseauPourCharges({
      postes: [{ id: 'S', name: 'Source', lon: 9, lat: 42, is_source: true }],
      lignes: [{ id: 'S-A', posteA: 'S', posteB: 'A', horsService: true, origine: null }],
      groupes: [],
    });
    expect(reseau).toEqual({
      postes: [{ id: 'S', is_source: true }],
      lignes: [{ id: 'S-A', poste_a: 'S', poste_b: 'A', hors_service: true }],
    });
  });
});
