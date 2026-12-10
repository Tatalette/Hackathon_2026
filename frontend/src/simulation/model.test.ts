import { describe, expect, it } from 'vitest';
import type { NetworkGeoJson, NetworkState } from '../types/api';
import { splitNetwork } from '../utils/network';
import {
  type SimNetwork,
  fromNetwork,
  groupeParDefaut,
  groupesAGenerer,
  namesOf,
  nouvelIdPoste,
  posteLePlusProche,
  simulatedState,
  sontRelies,
  toNetwork,
} from './model';

const reseau: SimNetwork = {
  postes: [
    { id: 'P1', name: 'Source', lon: 9, lat: 42, is_source: true },
    { id: 'P2', name: 'Milieu', lon: 9.1, lat: 42.1, is_source: false },
    { id: 'P3', name: 'Bout', lon: 9.2, lat: 42.2, is_source: false },
  ],
  lignes: [
    { id: 'P1-P2', posteA: 'P1', posteB: 'P2', horsService: null, origine: null },
    { id: 'P2-P3', posteA: 'P2', posteB: 'P3', horsService: null, origine: null },
  ],
  groupes: [],
};

const statut = (s: NetworkState, id: string) => s.postes.find((p) => p.id === id)?.statut;

describe('simulation : modèle éditable', () => {
  it('fait l’aller-retour réseau → modèle → réseau', () => {
    const net = toNetwork(reseau);
    const { postes, lignes } = splitNetwork(net);
    expect(postes.map((p) => p.properties.id)).toEqual(['P1', 'P2', 'P3']);
    expect(lignes[0]?.geometry.coordinates).toEqual([
      [9, 42],
      [9.1, 42.1],
    ]);
    const names = namesOf(reseau, new Map());
    const retour = fromNetwork(net as NetworkGeoJson, names);
    expect(retour.postes.map((p) => p.name)).toEqual(['Source', 'Milieu', 'Bout']);
    expect(retour.lignes.map((l) => l.id)).toEqual(['P1-P2', 'P2-P3']);
  });

  it('ignore les lignes dont un poste a disparu', () => {
    const sans = { ...reseau, postes: reseau.postes.filter((p) => p.id !== 'P3') };
    expect(splitNetwork(toNetwork(sans)).lignes).toHaveLength(1);
  });

  it('recalcule l’alimentation, lignes forcées hors service comprises', () => {
    expect(statut(simulatedState(reseau, undefined), 'P3')).toBe('risque_n1');
    const coupe: SimNetwork = {
      ...reseau,
      lignes: reseau.lignes.map((l) => (l.id === 'P1-P2' ? { ...l, horsService: true } : l)),
    };
    const etat = simulatedState(coupe, undefined);
    expect(etat.lignes.find((l) => l.id === 'P1-P2')?.etat).toBe('indisponible');
    expect(statut(etat, 'P2')).toBe('non_alimente');
    expect(statut(etat, 'P1')).toBe('alimente');
  });

  it('garde l’état réel des lignes non forcées', () => {
    const reel: NetworkState = {
      datetime: '2025-01-01T00:00:00',
      source: 'histo',
      lignes: [
        { id: 'P2-P3', etat: 'consigne', origine: 'serie', transit_mw: null, contraintes: [] },
      ],
      postes: [],
    };
    const etat = simulatedState(reseau, reel);
    expect(etat.lignes.find((l) => l.id === 'P2-P3')?.etat).toBe('consigne');
    expect(statut(etat, 'P3')).toBe('non_alimente');
  });

  it('donne des identifiants libres et repère les postes déjà reliés', () => {
    expect(nouvelIdPoste(reseau)).toBe('Sim1');
    expect(
      nouvelIdPoste({
        ...reseau,
        postes: [...reseau.postes, { id: 'Sim1', name: '', lon: 0, lat: 0, is_source: false }],
      }),
    ).toBe('Sim2');
    expect(sontRelies(reseau, 'P2', 'P1')).toBe(true);
    expect(sontRelies(reseau, 'P1', 'P3')).toBe(false);
  });

  it('génère un groupe de secours par poste non alimenté ou à risque, sans doublon', () => {
    const etat = simulatedState(reseau, undefined);
    const groupes = groupesAGenerer(reseau, etat);
    // P1 (source) est alimenté ; P2 et P3 sont à risque N-1 (une seule ligne les relie).
    expect(groupes.map((g) => g.poste_htb_id)).toEqual(['P2', 'P3']);
    expect(groupes[0]?.nom).toBe('Groupe secours Milieu');
    expect(groupesAGenerer(reseau, etat)).toEqual(groupes);
    const premier = groupes[0];
    if (!premier) throw new Error('aucun groupe généré');
    const equipe = { ...reseau, groupes: [{ ...premier, id: 'GESim1' }] };
    expect(groupesAGenerer(equipe, etat).map((g) => g.poste_htb_id)).toEqual(['P3']);
  });
});

describe('groupe posé au raccourci G', () => {
  it('se rattache au poste le plus proche, aux coordonnées de la souris', () => {
    const sim: SimNetwork = {
      postes: [
        { id: 'P1', name: 'Un', lon: 9.0, lat: 42.0, is_source: true },
        { id: 'P2', name: 'Deux', lon: 9.4, lat: 42.6, is_source: false },
      ],
      lignes: [],
      groupes: [],
    };
    const poste = posteLePlusProche(sim, [9.35, 42.55]);
    expect(poste).toBe('P2');
    const g = groupeParDefaut('Groupe fictif 1', poste, [9.35, 42.55]);
    expect(g).toMatchObject({ poste_htb_id: 'P2', lon: 9.35, lat: 42.55, etat: 'disponible' });
  });
});
