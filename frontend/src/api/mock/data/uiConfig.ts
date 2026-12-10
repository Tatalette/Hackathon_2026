import type { UiConfig } from '../../../types/api';

/** Réplique de ce que renverra `GET /config/ui` (le backend lit ces valeurs dans config.yaml). */
export const MOCK_UI_CONFIG: UiConfig = {
  states: {
    disponible: { label: 'Disponible', color: '#2e7d32' },
    consigne: { label: 'Consignée', color: '#f9a825' },
    indisponible: { label: 'Indisponible', color: '#c62828' },
    special: { label: 'État spécial', color: '#6a1b9a' },
  },
  poste_status: {
    alimente: { label: 'Alimenté', color: '#1565c0' },
    risque_n1: { label: 'À risque N-1', color: '#ef6c00' },
    non_alimente: { label: 'Non alimenté', color: '#b71c1c' },
  },
  secours_status: {
    total: { label: 'Secours total', color: '#2e7d32' },
    partiel: { label: 'Secours partiel', color: '#ef6c00' },
    nul: { label: 'Aucun secours', color: '#b71c1c' },
  },
  alert_levels: {
    critique: { label: 'Critique', color: '#b71c1c' },
    majeur: { label: 'Majeur', color: '#ef6c00' },
    info: { label: 'Information', color: '#1565c0' },
  },
  thresholds: {
    transit_fort_mw: 35,
  },
};
