/**
 * Position du soleil, pour le cycle jour / nuit de la carte.
 * Formules simplifiées de l'almanach (précision de l'ordre du dixième de degré, largement
 * suffisante pour savoir s'il fait jour). Les dates sont en millisecondes UTC.
 */

/** Centre approximatif de la Corse (Corte). */
export const CORSE_SUN_POINT = { lat: 42.3, lon: 9.15 };

const RAD = Math.PI / 180;

/** Hauteur du soleil au-dessus de l'horizon, en degrés (négative la nuit). */
export function sunElevation(ms: number, lat: number, lon: number): number {
  const d = ms / 86_400_000 + 2440587.5 - 2451545.0; // jours depuis J2000
  const g = (357.529 + 0.98560028 * d) * RAD; // anomalie moyenne
  const q = 280.459 + 0.98564736 * d; // longitude moyenne
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD; // longitude écliptique
  const e = (23.439 - 0.00000036 * d) * RAD; // obliquité
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const gmstDeg = (18.697374558 + 24.06570982441908 * d) * 15;
  const h = (gmstDeg + lon) * RAD - ra; // angle horaire
  const sinElev =
    Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(h);
  return Math.asin(sinElev) / RAD;
}

const smoothstep = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/**
 * Obscurité de 0 (jour) à 1 (nuit noire) : elle commence quand le soleil passe sous
 * l'horizon et devient complète à la fin du crépuscule nautique (−12°).
 */
export function nightLevel(elevationDeg: number): number {
  return smoothstep((0.5 - elevationDeg) / 12.5);
}

/** Teinte de crépuscule (aube, coucher), de 0 à 1, maximale quand le soleil frôle l'horizon. */
export function twilightLevel(elevationDeg: number): number {
  return Math.max(0, 1 - Math.abs(elevationDeg + 1) / 6);
}

/** Obscurité au-dessus de la Corse à une date donnée. */
export function corseNight(ms: number): { night: number; twilight: number } {
  const elev = sunElevation(ms, CORSE_SUN_POINT.lat, CORSE_SUN_POINT.lon);
  return { night: nightLevel(elev), twilight: twilightLevel(elev) };
}
