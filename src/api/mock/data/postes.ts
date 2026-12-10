/**
 * Postes factices. Identifiants anonymisés comme dans le jeu de référence (Poste10 → Poste45),
 * coordonnées inventées mais plausibles (dans l'emprise réelle : lat 41.37–42.81, lon 8.70–9.49).
 */
export interface MockPoste {
  id: string;
  lat: number;
  lon: number;
  is_source?: boolean;
}

export const MOCK_POSTES: MockPoste[] = [
  { id: 'Poste10', lat: 41.93, lon: 8.78, is_source: true },
  { id: 'Poste11', lat: 42.68, lon: 9.43, is_source: true },
  { id: 'Poste12', lat: 42.55, lon: 9.42 },
  { id: 'Poste13', lat: 41.6, lon: 9.25, is_source: true },
  { id: 'Poste14', lat: 41.97, lon: 8.86 },
  { id: 'Poste15', lat: 42.79, lon: 9.46 },
  { id: 'Poste16', lat: 42.3, lon: 9.15 },
  { id: 'Poste17', lat: 42.1, lon: 9.45 },
  { id: 'Poste18', lat: 42.55, lon: 8.78 },
  { id: 'Poste19', lat: 41.86, lon: 9.37 },
  { id: 'Poste20', lat: 42.0, lon: 9.33 },
  { id: 'Poste21', lat: 42.62, lon: 9.37 },
  { id: 'Poste22', lat: 41.68, lon: 8.92 },
  { id: 'Poste23', lat: 42.74, lon: 9.4 },
  { id: 'Poste24', lat: 41.9, lon: 8.96 },
  { id: 'Poste25', lat: 42.45, lon: 9.3 },
  { id: 'Poste26', lat: 42.15, lon: 9.25 },
  { id: 'Poste27', lat: 42.2, lon: 9.05 },
  { id: 'Poste28', lat: 42.82, lon: 9.37 },
  { id: 'Poste29', lat: 42.62, lon: 8.95 },
  { id: 'Poste30', lat: 41.76, lon: 9.05 },
  { id: 'Poste31', lat: 41.45, lon: 9.16 },
  { id: 'Poste32', lat: 42.4, lon: 9.48 },
  { id: 'Poste33', lat: 41.56, lon: 8.98 },
  { id: 'Poste34', lat: 41.97, lon: 9.12 },
  { id: 'Poste35', lat: 42.06, lon: 9.2 },
  { id: 'Poste36', lat: 42.13, lon: 8.7 },
  { id: 'Poste37', lat: 41.82, lon: 9.2 },
  { id: 'Poste38', lat: 42.36, lon: 8.92 },
  { id: 'Poste39', lat: 42.27, lon: 8.73 },
  { id: 'Poste40', lat: 42.4, lon: 9.06 },
  { id: 'Poste41', lat: 42.1, lon: 8.95 },
  { id: 'Poste42', lat: 41.63, lon: 8.9 },
  { id: 'Poste43', lat: 42.0, lon: 8.84 },
  { id: 'Poste44', lat: 42.69, lon: 9.29 },
  { id: 'Poste45', lat: 42.25, lon: 8.86 },
];
