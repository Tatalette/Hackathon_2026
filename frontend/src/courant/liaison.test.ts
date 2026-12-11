import { describe, expect, it } from 'vitest';
import type { SimNetwork } from '../simulation/model';
import { choisirLiaison } from './liaison';
import { detecterSimulation } from './moteur/detection';

const poste = (id: string, name: string, lon: number, lat: number) => ({
  id,
  name,
  lon,
  lat,
  is_source: false,
});

/** Trois postes réels, et deux postes ajoutés en simulation (près de Corte et de Bastia). */
const sim: SimNetwork = {
  postes: [
    poste('P1', 'Corte', 9.15, 42.306),
    poste('P2', 'Bastia', 9.451, 42.697),
    poste('P3', 'Ajaccio', 8.739, 41.919),
    poste('Sim1', 'Nouveau poste 1', 9.2, 42.35),
    poste('Sim3', 'Nouveau poste 3', 9.43, 42.66),
  ],
  lignes: [
    { id: 'P1-P2', posteA: 'P1', posteB: 'P2', horsService: null, origine: null },
    { id: 'P2-Sim3', posteA: 'P2', posteB: 'Sim3', horsService: null, origine: null },
  ],
  groupes: [],
};

const ids = (question: string) => {
  const choix = choisirLiaison(sim, question);
  return 'erreur' in choix ? choix.erreur : `${choix.a.id}-${choix.b.id}`;
};

describe('choisirLiaison', () => {
  it('relie un poste cité au plus proche auquel il n’est pas encore relié', () => {
    // Bastia est le plus proche de Sim3, mais déjà relié : le suivant est Sim1.
    expect(ids('Relie le nouveau poste 3 avec le poste le plus proche')).toBe('Sim3-Sim1');
    expect(ids('relie le poste 1 au poste le plus proche')).toBe('Sim1-P1');
  });

  it('sans poste cité, « le plus proche » part du dernier poste ajouté', () => {
    expect(ids('Relie-le au poste le plus proche')).toBe('Sim3-Sim1');
  });

  it('relie deux postes cités, dans l’ordre de la phrase', () => {
    expect(ids('Relie le poste 1 à Ajaccio')).toBe('Sim1-P3');
    expect(ids('connecte Ajaccio avec le nouveau poste 3')).toBe('P3-Sim3');
  });

  it('un seul poste cité : relié au dernier poste ajouté', () => {
    expect(ids('Relie à Ajaccio')).toBe('Sim3-P3');
  });

  it('une commune sans poste à son nom : le poste le plus proche de la commune', () => {
    // Le nouveau poste 3 est le plus près de Biguglia (plus que Bastia).
    expect(ids('Relie le poste 1 à Biguglia')).toBe('Sim1-Sim3');
    expect(ids('Relie le poste 1 à Corte')).toBe('Sim1-P1');
  });

  it('rien de reconnu : explique comment faire', () => {
    expect(ids('relie les postes')).toMatch(/Exemples/);
  });
});

describe('détection de « relier »', () => {
  it.each([
    'Relie le nouveau poste 3 avec le poste le plus proche',
    'relie le poste 3 à Corte',
    'connecte le nouveau poste 1 à Bastia',
  ])('« %s » relie des postes (n’en ajoute pas)', (question) => {
    expect(detecterSimulation(question)?.kind).toBe('ajouter_ligne');
  });

  it('« ajoute un nouveau poste » ajoute toujours un poste', () => {
    expect(detecterSimulation('ajoute un nouveau poste')?.kind).toBe('ajouter_poste');
  });
});
