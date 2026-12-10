import { describe, expect, it } from 'vitest';
import { CORSE_SUN_POINT, corseNight, nightLevel, sunElevation } from './sun';

const at = (iso: string) => Date.parse(`${iso}Z`);
const elev = (iso: string) => sunElevation(at(iso), CORSE_SUN_POINT.lat, CORSE_SUN_POINT.lon);

describe('soleil sur la Corse', () => {
  it('est haut à midi solaire en été, sous l’horizon à minuit', () => {
    // Midi solaire vers 11:23 UTC ; hauteur max ≈ 90 − 42,3 + 23,4 ≈ 71°.
    expect(elev('2025-06-21T11:23:00')).toBeGreaterThan(69);
    expect(elev('2025-06-21T23:30:00')).toBeLessThan(-20);
  });

  it('se lève vers 06:50 UTC et se couche vers 16:00 UTC début décembre', () => {
    expect(elev('2025-12-10T06:30:00')).toBeLessThan(0);
    expect(elev('2025-12-10T07:15:00')).toBeGreaterThan(0);
    expect(elev('2025-12-10T15:45:00')).toBeGreaterThan(0);
    expect(elev('2025-12-10T16:30:00')).toBeLessThan(0);
  });

  it('assombrit progressivement la carte au coucher du soleil', () => {
    expect(nightLevel(10)).toBe(0);
    expect(nightLevel(-20)).toBe(1);
    expect(nightLevel(-5)).toBeGreaterThan(0.2);
    expect(nightLevel(-5)).toBeLessThan(0.8);
    expect(corseNight(at('2025-12-10T12:00:00')).night).toBe(0);
    expect(corseNight(at('2025-12-10T22:00:00')).night).toBe(1);
  });
});
