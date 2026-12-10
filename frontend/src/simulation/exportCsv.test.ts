import { describe, expect, it } from 'vitest';
import { simulationCsv } from './exportCsv';
import { simulatedState } from './model';
import type { SimNetwork } from './model';

const reseau: SimNetwork = {
  postes: [
    { id: 'P1', name: 'Source; nord', lon: 9, lat: 42.5, is_source: true },
    { id: 'Sim1', name: 'Nouveau', lon: 9.1234567, lat: 42, is_source: false },
  ],
  lignes: [{ id: 'P1-Sim1', posteA: 'P1', posteB: 'Sim1', horsService: true, origine: null }],
  groupes: [
    {
      id: 'GESim1',
      poste_htb_id: 'Sim1',
      nom: 'Groupe fictif 1',
      puissance_kw: 800,
      type_carburant: 'diesel',
      autonomie_h: 36,
      mobile: 1,
      etat: 'disponible',
      lat: 42.01,
      lon: 9.13,
    },
  ],
};

describe('export CSV de la simulation', () => {
  it('écrit postes, lignes et groupes, séparateur « ; » et virgule décimale', () => {
    const lignes = simulationCsv(reseau, simulatedState(reseau, undefined)).split('\r\n');
    expect(lignes[0]).toBe(
      'type;id;nom;latitude;longitude;poste_source;statut_alimentation;poste_a;poste_b;etat;forcage;puissance_kw;carburant;autonomie_h;origine',
    );
    expect(lignes[1]).toBe(
      'poste;P1;"Source; nord";42,500000;9,000000;oui;alimente;;;;;;;;réseau réel',
    );
    expect(lignes[2]).toBe('poste;Sim1;Nouveau;42,000000;9,123457;non;non_alimente;;;;;;;;ajouté');
    expect(lignes[3]).toBe(
      'ligne;P1-Sim1;"Source; nord – Nouveau";;;;;P1;Sim1;indisponible;hors service;;;;ajouté',
    );
    expect(lignes[4]).toBe(
      'groupe_electrogene;GESim1;Groupe fictif 1;42,010000;9,130000;;;Sim1;;disponible;;800;diesel;36;fictif',
    );
  });
});
