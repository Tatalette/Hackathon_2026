import type { MeteoGrille } from '../../../types/api';

/**
 * Réponse factice de `GET /meteo/grille` (rafales seulement), à la forme près celle du backend.
 * 48 heures à partir d'aujourd'hui 00:00 (heure locale), grille de 0,1° sur la Corse.
 * Coup de vent fictif demain après-midi : fort en Balagne et à l'extrême sud, plus modéré au
 * Cap Corse, faible ailleurs. Les valeurs sont déterministes (aucun tirage aléatoire).
 */
const PAS_DEG = 0.1;
const LAT_MIN = 41.3;
const LAT_MAX = 43.1;
const LON_MIN = 8.5;
const LON_MAX = 9.7;
const HEURES = 48;

/** Foyers de vent fort : centre, amplitude (km/h) et rayon (degrés). */
const FOYERS = [
  { lat: 42.6, lon: 8.85, amplitude: 80, rayon: 0.2 }, // Balagne
  { lat: 41.5, lon: 9.2, amplitude: 80, rayon: 0.2 }, // Extrême sud, Bouches de Bonifacio
  { lat: 42.92, lon: 9.4, amplitude: 45, rayon: 0.18 }, // Cap Corse
];
/** Heure du pic, comptée depuis aujourd'hui 00:00 : demain 15 h. */
const HEURE_PIC = 24 + 15;

const pad = (n: number) => String(n).padStart(2, '0');
const isoLocal = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;

function serie(debut: number, fin: number): number[] {
  const n = Math.round((fin - debut) / PAS_DEG);
  return Array.from({ length: n + 1 }, (_, i) => Math.round((debut + i * PAS_DEG) * 100) / 100);
}

function rafale(lat: number, lon: number, heure: number): number {
  const temps = Math.exp(-(((heure - HEURE_PIC) / 7) ** 2));
  const foyers = FOYERS.reduce((total, f) => {
    const d2 = ((lat - f.lat) / f.rayon) ** 2 + ((lon - f.lon) / (f.rayon * 1.35)) ** 2;
    return total + f.amplitude * Math.exp(-d2);
  }, 0);
  const fond = 28 + 8 * Math.sin((heure / 24) * 2 * Math.PI);
  return Math.round((fond + foyers * (0.25 + 0.75 * temps)) * 10) / 10;
}

export function buildMockMeteoGrille(): MeteoGrille {
  const minuit = new Date();
  minuit.setHours(0, 0, 0, 0);
  const lats = serie(LAT_MIN, LAT_MAX);
  const lons = serie(LON_MIN, LON_MAX);
  const instants = Array.from({ length: HEURES }, (_, h) =>
    isoLocal(new Date(minuit.getTime() + h * 3600_000)),
  );
  return {
    source: 'scenario',
    modele: 'données factices (mock)',
    genere_le: isoLocal(new Date()),
    instants,
    lats,
    lons,
    unites: { wind_gusts_10m: 'km/h' },
    valeurs: {
      wind_gusts_10m: instants.map((_, h) =>
        lats.map((lat) => lons.map((lon) => rafale(lat, lon, h))),
      ),
    },
  };
}
