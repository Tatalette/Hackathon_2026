import type { UiConfig } from '../../../types/api';

/** Réplique de ce que renverra `GET /config/ui` (le backend lit ces valeurs dans config.yaml). */
export const MOCK_UI_CONFIG: UiConfig = {
  states: {
    disponible: { label: 'Disponible', color: '#2e7d32' },
    consigne: { label: 'Consignée', color: '#f9a825' },
    indisponible: { label: 'Indisponible', color: '#c62828' },
    special: { label: 'État spécial', color: '#6a1b9a' },
    fictif: { label: 'Consignation simulée', color: '#6c3fc4' },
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
    inconnu: { label: 'Reprise inconnue', color: '#4a7fb5' },
  },
  alert_levels: {
    critique: { label: 'Critique', color: '#b71c1c' },
    majeur: { label: 'Majeur', color: '#ef6c00' },
    info: { label: 'Information', color: '#1565c0' },
  },
  thresholds: {
    chemins_isole: 0,
    chemins_fragile: 1,
    transit_fort_mw: 30,
  },
  meteo: {
    phenomenes: {
      vent_violent: { label: 'Vent violent', color: '#5b8def' },
      orage: { label: 'Orage', color: '#8e44ad' },
    },
    seuils: {
      rafales_kmh: { vigilance: 70, critique: 100 },
      codes_orage: [95, 96, 99],
      codes_orage_critique: [96, 99],
      cape_orage_jkg: 1000,
      pluie_orage_mm: 2.0,
    },
  },
};
