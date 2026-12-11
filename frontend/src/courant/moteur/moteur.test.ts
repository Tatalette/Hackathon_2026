import { describe, expect, it } from 'vitest';
import { buildMockNetwork } from '../../api/mock/data/network';
import { MOCK_UI_CONFIG } from '../../api/mock/data/uiConfig';
import type { NetworkState } from '../../types/api';
import { CORSE_BOUNDS } from '../../utils/geo';
import { splitNetwork } from '../../utils/network';
import { nameStationFeatures } from '../../utils/placeNames';
import { detecter, normaliser, trouverCommune } from './detection';
import {
  type ContexteCarte,
  type DonneesVent,
  reponseEtat,
  reponseLieu,
  reponseReseau,
  reponseVent,
  zoneAutour,
} from './reponses';
import { ReponseInvalide, validerTexteLlm } from './spec';

const { lignes, postes } = splitNetwork(buildMockNetwork());
const names = nameStationFeatures(postes);
function defini<T>(valeur: T | null | undefined): T {
  if (valeur === null || valeur === undefined) throw new Error('valeur attendue');
  return valeur;
}
const premiere = defini(lignes[0]);

function contexte(horsService: string[] = []): ContexteCarte {
  const state: NetworkState = {
    datetime: '2025-03-14T10:00:00',
    source: 'histo',
    lignes: lignes.map((l) => ({
      id: l.properties.id,
      etat: horsService.includes(l.properties.id) ? 'consigne' : 'disponible',
      origine: 'serie',
      transit_mw: null,
      contraintes: [],
    })),
    postes: [],
  };
  return { config: MOCK_UI_CONFIG, lignes, postes, names, state };
}

const { critique, vigilance } = MOCK_UI_CONFIG.meteo.seuils.rafales_kmh;

describe('détection', () => {
  it('normalise accents, casse et ponctuation', () => {
    expect(normaliser('Où sont les pylônes ?')).toBe(' ou sont les pylones ');
  });

  it.each([
    ['Montre-moi les lignes haute tension d’EDF en Corse', 'reseau'],
    ['Et avec le vent de demain ?', 'vent'],
    ['Des rafales autour de Calvi ?', 'vent'],
    ['Quelles lignes sont hors service ?', 'etat'],
    ['Les lignes consignées près de Corte', 'etat'],
    ['Et autour d’Ajaccio ?', 'lieu'],
    ['Quelle heure est-il ?', 'inconnu'],
  ])('« %s » → %s', (question, intention) => {
    expect(detecter(question).intention).toBe(intention);
  });

  it.each([
    ['Ajoute un poste à l’endroit optimal en fonction du coût', undefined],
    ['Ajoute-moi un poste au meilleur coût', undefined],
    ['Quel est le meilleur endroit pour un nouveau poste ?', undefined],
    ['Place un poste au meilleur prix près de Calvi', 'Calvi'],
  ])('« %s » → poste au meilleur coût', (question, cible) => {
    expect(detecter(question).actionSimulation).toEqual({ kind: 'ajouter_poste_optimal', cible });
  });

  it('un ajout simple, ou entre deux communes, reste inchangé', () => {
    expect(detecter('Ajoute un poste').actionSimulation).toEqual({ kind: 'ajouter_poste' });
    expect(detecter('Ajoute un poste entre Calvi et Corte').actionSimulation).toMatchObject({
      entre: ['Calvi', 'Corte'],
    });
  });

  it('reconnaît une commune, même sans article', () => {
    expect(trouverCommune('les lignes près de Calvi')?.name).toBe('Calvi');
    expect(trouverCommune('vent à ile rousse')?.name).toBe("L'Île-Rousse");
    expect(trouverCommune('le réseau en Corse')).toBeNull();
  });
});

describe('réponses', () => {
  it('réseau : couleurs par tension, toute la Corse, chiffres du réseau', () => {
    const r = reponseReseau(contexte());
    expect(r.carte).toEqual({
      couleurs: 'tension',
      surbrillance: [],
      cadrage: CORSE_BOUNDS,
      filtre: null,
    });
    expect(r.reponse).toContain(`${postes.length} postes`);
    expect(r.reponse).toContain('SACOI');
  });

  it('état : aucune ligne hors service', () => {
    const r = reponseEtat(contexte(), null);
    expect(r.reponse).toContain('toutes les lignes sont en service');
    expect(r.carte?.surbrillance).toEqual([]);
  });

  it('état : met en avant et liste les lignes hors service', () => {
    const r = reponseEtat(contexte([premiere.properties.id]), null);
    expect(r.carte?.couleurs).toBe('etat');
    expect(r.carte?.surbrillance).toEqual([premiere.properties.id]);
    expect(r.liste?.elements).toHaveLength(1);
    expect(r.liste?.elements[0]?.valeur).toBe(MOCK_UI_CONFIG.states.consigne.label);
    expect(r.carte?.cadrage).not.toBeNull();
  });

  it('vent : compte les liaisons au-delà du seuil critique, classement décroissant', () => {
    const rafales = new Map(lignes.map((l, i) => [l.properties.id, i === 0 ? critique + 8 : 40]));
    const vent: DonneesVent = { rafales, jour: '2026-12-11', modele: 'test' };
    const r = reponseVent(contexte(), vent, null);
    expect(r.carte?.couleurs).toBe('vent');
    expect(r.reponse).toMatch(
      /^Demain, les rafales atteignent \d+\u00a0km\/h ou plus sur 1\u00a0liaison/,
    );
    expect(r.liste?.elements[0]?.valeur).toBe(`${critique + 8} km/h`);
    // Tous les circuits de la liaison exposée sont mis en avant.
    const circuits = lignes.filter((l) => l.properties.liaison === premiere.properties.liaison);
    expect(r.carte?.surbrillance.sort()).toEqual(circuits.map((l) => l.properties.id).sort());
  });

  it('vent : seuil de vigilance seulement', () => {
    const rafales = new Map(lignes.map((l, i) => [l.properties.id, i === 0 ? vigilance + 1 : 30]));
    const r = reponseVent(contexte(), { rafales, jour: '2026-12-11', modele: 'test' }, null);
    expect(r.reponse).toContain(`aucune liaison n’atteint ${critique}`);
  });

  it('vent : sans prévision, ne change pas la carte', () => {
    const r = reponseVent(contexte(), null, null);
    expect(r.carte).toBeNull();
  });

  it('lieu : postes de la zone et lignes qui les touchent', () => {
    const corte = defini(trouverCommune('Corte'));
    const zone = zoneAutour(corte, contexte());
    expect(zone.postes.length).toBeGreaterThan(0);
    const r = reponseLieu(contexte(), corte);
    // Seules la zone et les extrémités de ses lignes restent sur la carte.
    const filtre = defini(r.carte?.filtre ?? undefined);
    expect(filtre.lignes).toEqual(zone.lignes.map((l) => l.properties.id));
    for (const p of zone.postes) expect(filtre.postes).toContain(p.properties.id);
    for (const l of zone.lignes) {
      expect(filtre.postes).toContain(l.properties.poste_a);
      expect(filtre.postes).toContain(l.properties.poste_b);
    }
    expect(filtre.lignes.length).toBeLessThan(contexte().lignes.length);
    expect(r.reponse).toContain('Autour de Corte');
    const ajaccio = reponseLieu(contexte(), defini(trouverCommune('Ajaccio')));
    expect(ajaccio.titre).toBe('Le réseau autour d’Ajaccio');
    expect(ajaccio.reponse).toMatch(/^Autour d’Ajaccio/);
  });
});

describe('validerTexteLlm', () => {
  const valide = {
    intention: 'vent',
    titre: 'Vent de demain',
    reponse: 'Deux liaisons dépassent 100 km/h.',
    relances: ['Et le réseau ?'],
    lieu: null,
  };

  it('accepte une réponse conforme', () => {
    expect(validerTexteLlm(valide)).toEqual(valide);
  });

  it('refuse une intention inconnue ou des relances trop nombreuses', () => {
    expect(() => validerTexteLlm({ ...valide, intention: 'camembert' })).toThrow(ReponseInvalide);
    expect(() => validerTexteLlm({ ...valide, relances: ['a', 'b', 'c', 'd', 'e'] })).toThrow(
      ReponseInvalide,
    );
  });
});
