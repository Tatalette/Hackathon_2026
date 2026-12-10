import { describe, expect, it } from 'vitest';
import { buildMockNetwork } from '../api/mock/data/network';
import { splitNetwork } from '../utils/network';
import {
  type Candidat,
  boiteTexte,
  choisirEtiquettes,
  prioriteSommet,
  prioritesPostes,
  prioriteVille,
} from './etiquettes';
import { SOMMETS, VILLES } from './places';

const candidat = (cle: string, x: number, y: number, priorite: number, texte = cle): Candidat => ({
  cle,
  texte,
  boite: [x, y, x + 60, y + 14],
  priorite,
});

describe('priorités', () => {
  const ville = (nom: string) =>
    VILLES.find((v) => v.name === nom) ?? { name: nom, lon: 0, lat: 0 };

  it('classe les villes par population', () => {
    expect(prioriteVille(ville('Ajaccio'))).toBeGreaterThan(prioriteVille(ville('Bastia')));
    expect(prioriteVille(ville('Bastia'))).toBeGreaterThan(prioriteVille(ville('Porto-Vecchio')));
    expect(prioriteVille(ville('Corte'))).toBeGreaterThan(prioriteVille(ville('Saint-Florent')));
    for (const v of VILLES) expect(prioriteVille(v)).toBeLessThanOrEqual(1000);
  });

  it('met les villes au-dessus des postes, et les postes au-dessus des sommets', () => {
    const { postes, lignes } = splitNetwork(buildMockNetwork());
    const prio = [...prioritesPostes(postes, lignes).values()];
    const villeMin = Math.min(...VILLES.map(prioriteVille));
    expect(Math.max(...prio)).toBeLessThan(villeMin);
    expect(Math.min(...prio)).toBeGreaterThanOrEqual(0);
    for (const s of SOMMETS) expect(prioriteSommet(s)).toBeLessThan(0);
  });

  it('donne plus de poids à un poste relié à plus de liaisons', () => {
    const { postes, lignes } = splitNetwork(buildMockNetwork());
    const prio = prioritesPostes(postes, lignes);
    const degre = (id: string) =>
      new Set(
        lignes
          .filter((l) => l.properties.poste_a === id || l.properties.poste_b === id)
          .map((l) => l.properties.liaison),
      ).size;
    const [a, b] = postes.filter((p) => !p.properties.is_source).map((p) => p.properties.id);
    if (a && b && degre(a) !== degre(b)) {
      expect((prio.get(a) ?? 0) > (prio.get(b) ?? 0)).toBe(degre(a) > degre(b));
    }
  });
});

describe('choisirEtiquettes', () => {
  it('garde la plus importante quand deux étiquettes se chevauchent', () => {
    const gardees = choisirEtiquettes([
      candidat('petite', 10, 10, 100),
      candidat('grande', 30, 15, 900),
    ]);
    expect([...gardees]).toEqual(['grande']);
  });

  it('garde les deux si elles ne se touchent pas', () => {
    const gardees = choisirEtiquettes([candidat('a', 0, 0, 1), candidat('b', 200, 0, 1)]);
    expect(gardees.size).toBe(2);
  });

  it('ne répète pas un même nom tout proche (ville et poste du même nom)', () => {
    const gardees = choisirEtiquettes([
      candidat('ville', 0, 0, 900, 'Bastia'),
      candidat('poste', 0, 40, 200, 'Bastia'),
      candidat('loin', 0, 400, 200, 'Bastia'),
    ]);
    expect([...gardees].sort()).toEqual(['loin', 'ville']);
  });
});

describe('boiteTexte', () => {
  it('place la boîte selon l’ancre et la ligne de base, comme deck.gl', () => {
    expect(boiteTexte(100, 50, 40, 10, 'middle', 'bottom')).toEqual([80, 40, 120, 50]);
    expect(boiteTexte(100, 50, 40, 10, 'start', 'center')).toEqual([100, 45, 140, 55]);
  });
});

describe('points obstacles', () => {
  const point = (cle: string, x: number, y: number, priorite: number, ancre = cle): Candidat => ({
    cle,
    boite: [x, y, x + 10, y + 10],
    priorite,
    ancre,
    obstacle: true,
  });

  it('masque le nom d’un poste posé sur le point d’une ville', () => {
    const garde = choisirEtiquettes([
      point('pt-ville', 100, 100, 450),
      { ...candidat('poste', 95, 98, 200), ancre: 'poste' },
    ]);
    expect(garde.has('poste')).toBe(false);
    // L'obstacle lui-même n'est jamais une étiquette.
    expect(garde.has('pt-ville')).toBe(false);
  });

  it('ne masque pas le nom de son propre point, ni les noms de villes dessinés au-dessus', () => {
    const garde = choisirEtiquettes([
      point('pt-poste', 100, 100, 480, 'poste'),
      { ...candidat('poste', 95, 98, 200), ancre: 'poste' },
      point('pt-autre', 300, 100, 480, 'autre'),
      { ...candidat('ville', 295, 98, 900), auDessus: true },
    ]);
    expect(garde.has('poste')).toBe(true);
    expect(garde.has('ville')).toBe(true);
  });
});
