import { describe, expect, it } from 'vitest';
import { MOCK_UI_CONFIG } from '../api/mock/data/uiConfig';
import { adapterConfig } from './daltonisme';

describe('mode daltonien', () => {
  it('ne change rien en couleurs standard', () => {
    expect(adapterConfig(MOCK_UI_CONFIG, 'aucun')).toBe(MOCK_UI_CONFIG);
  });

  it('remplace le rouge des lignes indisponibles en protanopie, garde les libellés', () => {
    const c = adapterConfig(MOCK_UI_CONFIG, 'protanopie');
    expect(c.states.indisponible).toEqual({ label: 'Indisponible', color: '#56B4E9' });
    expect(c.poste_status.non_alimente.color).not.toBe(
      MOCK_UI_CONFIG.poste_status.non_alimente.color,
    );
    expect(c.meteo).toBe(MOCK_UI_CONFIG.meteo);
  });

  it('distingue chaque état des lignes dans chaque mode', () => {
    for (const mode of ['protanopie', 'deuteranopie', 'tritanopie'] as const) {
      const couleurs = Object.values(adapterConfig(MOCK_UI_CONFIG, mode).states).map(
        (e) => e.color,
      );
      expect(new Set(couleurs).size).toBe(couleurs.length);
    }
  });
});
