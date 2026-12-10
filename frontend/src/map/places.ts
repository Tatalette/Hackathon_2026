/**
 * Repères géographiques publics affichés sur le fond de carte (indépendants des données réseau).
 */
export interface Place {
  name: string;
  lon: number;
  lat: number;
  /** Habitants (ordre de grandeur, recensement INSEE récent) : classe les villes quand leurs
   *  noms se chevauchent. */
  population?: number;
}

export const VILLES: Place[] = [
  { name: 'Bastia', lon: 9.45, lat: 42.697, population: 48_500 },
  { name: 'Saint-Florent', lon: 9.303, lat: 42.681, population: 1_700 },
  { name: "L'Île-Rousse", lon: 8.937, lat: 42.634, population: 3_100 },
  { name: 'Calvi', lon: 8.757, lat: 42.567, population: 5_700 },
  { name: 'Corte', lon: 9.15, lat: 42.306, population: 7_800 },
  { name: 'Aléria', lon: 9.513, lat: 42.105, population: 2_200 },
  { name: 'Ghisonaccia', lon: 9.405, lat: 42.016, population: 4_400 },
  { name: 'Ajaccio', lon: 8.738, lat: 41.919, population: 73_000 },
  { name: 'Propriano', lon: 8.903, lat: 41.676, population: 3_800 },
  { name: 'Sartène', lon: 8.975, lat: 41.621, population: 3_500 },
  { name: 'Porto-Vecchio', lon: 9.279, lat: 41.591, population: 12_000 },
  { name: 'Bonifacio', lon: 9.159, lat: 41.387, population: 3_200 },
];

export const COMMUNES: Place[] = [
  { name: 'Biguglia', lon: 9.428, lat: 42.621 },
  { name: 'Furiani', lon: 9.418, lat: 42.655 },
  { name: 'Lucciana', lon: 9.424, lat: 42.545 },
  { name: 'Borgo', lon: 9.428, lat: 42.559 },
  { name: 'Vescovato', lon: 9.431, lat: 42.491 },
  { name: 'Penta-di-Casinca', lon: 9.456, lat: 42.467 },
  { name: 'Folelli', lon: 9.49, lat: 42.44 },
  { name: 'Moriani-Plage', lon: 9.528, lat: 42.389 },
  { name: 'Cervione', lon: 9.5, lat: 42.33 },
  { name: 'Prunelli-di-Fiumorbo', lon: 9.337, lat: 41.985 },
  { name: 'Ventiseri', lon: 9.37, lat: 41.943 },
  { name: 'Solenzara', lon: 9.4, lat: 41.858 },
  { name: 'Sainte-Lucie-de-Porto-V.', lon: 9.335, lat: 41.68 },
  { name: 'Zonza', lon: 9.17, lat: 41.748 },
  { name: 'Levie', lon: 9.123, lat: 41.705 },
  { name: 'Figari', lon: 9.126, lat: 41.489 },
  { name: 'Pianottoli-Caldarello', lon: 9.063, lat: 41.467 },
  { name: 'Monacia-d\'Aullène', lon: 9.025, lat: 41.519 },
  { name: 'Olmeto', lon: 8.919, lat: 41.722 },
  { name: 'Petreto-Bicchisano', lon: 8.967, lat: 41.774 },
  { name: 'Santa-Maria-Siché', lon: 8.978, lat: 41.853 },
  { name: 'Bastelica', lon: 9.065, lat: 42.001 },
  { name: 'Vizzavona', lon: 9.113, lat: 42.117 },
  { name: 'Venaco', lon: 9.159, lat: 42.213 },
  { name: 'Vivario', lon: 9.175, lat: 42.154 },
  { name: 'Albertacce', lon: 9.014, lat: 42.293 },
  { name: 'Calacuccia', lon: 9.015, lat: 42.335 },
  { name: 'Vico', lon: 8.782, lat: 42.172 },
  { name: 'Cargèse', lon: 8.597, lat: 42.137 },
  { name: 'Sagone', lon: 8.69, lat: 42.113 },
  { name: 'Tiuccia', lon: 8.715, lat: 42.065 },
  { name: 'Galeria', lon: 8.642, lat: 42.421 },
  { name: 'Porto', lon: 8.695, lat: 42.265 },
  { name: 'Piana', lon: 8.645, lat: 42.231 },
  { name: 'Belgodère', lon: 8.966, lat: 42.587 },
  { name: 'Palasca', lon: 9.01, lat: 42.586 },
  { name: 'Ponte-Leccia', lon: 9.167, lat: 42.396 },
  { name: 'Morosaglia', lon: 9.238, lat: 42.374 },
  { name: 'Casamozza', lon: 9.398, lat: 42.513 },
  { name: 'Lozzi', lon: 9.028, lat: 42.325 },
  { name: 'Ghisoni', lon: 9.198, lat: 42.085 },
  { name: 'Bocognano', lon: 9.071, lat: 42.09 },
  { name: 'Sarrola-Carcopino', lon: 8.812, lat: 41.973 },
  { name: 'Alata', lon: 8.782, lat: 41.963 },
  { name: 'Appietto', lon: 8.735, lat: 42.001 },
  { name: 'Coggia', lon: 8.72, lat: 42.14 },
  { name: 'Évisa', lon: 8.846, lat: 42.254 },
  { name: 'Patrimonio', lon: 9.364, lat: 42.705 },
  { name: 'Nonza', lon: 9.336, lat: 42.773 },
  { name: 'Centuri', lon: 9.35, lat: 42.967 },
  { name: 'Macinaggio', lon: 9.455, lat: 42.957 },
  { name: 'Ersa', lon: 9.395, lat: 42.978 },
  { name: 'Rogliano', lon: 9.421, lat: 42.964 },
  { name: 'Luri', lon: 9.39, lat: 42.878 },
  { name: 'Sisco', lon: 9.428, lat: 42.783 },
  { name: 'Brando', lon: 9.457, lat: 42.74 },
  { name: 'San-Martino-di-Lota', lon: 9.439, lat: 42.713 },
];

export const SOMMETS: Place[] = [
  { name: 'Monte Cinto 2706', lon: 8.945, lat: 42.379 },
  { name: 'Paglia Orba 2525', lon: 8.869, lat: 42.344 },
  { name: 'Monte Rotondo 2622', lon: 9.052, lat: 42.218 },
  { name: "Monte d'Oro 2389", lon: 9.124, lat: 42.153 },
  { name: 'Monte Renoso 2352', lon: 9.142, lat: 42.064 },
  { name: 'Monte Incudine 2134', lon: 9.208, lat: 41.854 },
];
