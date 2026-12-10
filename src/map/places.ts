/**
 * Repères géographiques publics affichés sur le fond de carte (indépendants des données réseau).
 */
export interface Place {
  name: string;
  lon: number;
  lat: number;
}

export const VILLES: Place[] = [
  { name: 'Bastia', lon: 9.45, lat: 42.697 },
  { name: 'Saint-Florent', lon: 9.303, lat: 42.681 },
  { name: "L'Île-Rousse", lon: 8.937, lat: 42.634 },
  { name: 'Calvi', lon: 8.757, lat: 42.567 },
  { name: 'Corte', lon: 9.15, lat: 42.306 },
  { name: 'Aléria', lon: 9.513, lat: 42.105 },
  { name: 'Ghisonaccia', lon: 9.405, lat: 42.016 },
  { name: 'Ajaccio', lon: 8.738, lat: 41.919 },
  { name: 'Propriano', lon: 8.903, lat: 41.676 },
  { name: 'Sartène', lon: 8.975, lat: 41.621 },
  { name: 'Porto-Vecchio', lon: 9.279, lat: 41.591 },
  { name: 'Bonifacio', lon: 9.159, lat: 41.387 },
];

export const SOMMETS: Place[] = [
  { name: 'Monte Cinto 2706', lon: 8.945, lat: 42.379 },
  { name: 'Paglia Orba 2525', lon: 8.869, lat: 42.344 },
  { name: 'Monte Rotondo 2622', lon: 9.052, lat: 42.218 },
  { name: "Monte d'Oro 2389", lon: 9.124, lat: 42.153 },
  { name: 'Monte Renoso 2352', lon: 9.142, lat: 42.064 },
  { name: 'Monte Incudine 2134', lon: 9.208, lat: 41.854 },
];
