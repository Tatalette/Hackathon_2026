import { describe, expect, it } from 'vitest';
import { densifyPath, displayAltitude, distanceKm, lonLatToTilePixel } from './terrain';

describe('lonLatToTilePixel', () => {
  it('place (0, 0) au centre du monde', () => {
    expect(lonLatToTilePixel(0, 0, 1)).toEqual({ x: 1, y: 1, px: 0, py: 0 });
  });

  it('retrouve la tuile Terrarium de la Corse au zoom 7', () => {
    const { x, y } = lonLatToTilePixel(9, 42, 7);
    expect([x, y]).toEqual([67, 47]);
  });

  it('donne un pixel dans la tuile', () => {
    const { px, py } = lonLatToTilePixel(9.15, 42.3, 10);
    expect(px).toBeGreaterThanOrEqual(0);
    expect(px).toBeLessThan(256);
    expect(py).toBeGreaterThanOrEqual(0);
    expect(py).toBeLessThan(256);
  });
});

describe('distanceKm', () => {
  it('mesure environ 111 km pour un degré de latitude', () => {
    expect(distanceKm([9, 42], [9, 43])).toBeCloseTo(111.2, 0);
  });
});

describe('densifyPath', () => {
  it('découpe un segment trop long en pas réguliers', () => {
    const path = densifyPath(
      [
        [9, 42],
        [9, 42.1],
      ],
      2,
    );
    // ≈ 11,1 km / 2 km → 6 segments, donc 7 points.
    expect(path).toHaveLength(7);
    expect(path[0]).toEqual([9, 42]);
    expect(path.at(-1)?.[1]).toBeCloseTo(42.1);
  });

  it('laisse intact un chemin déjà assez fin', () => {
    const path: [number, number][] = [
      [9, 42],
      [9.001, 42],
    ];
    expect(densifyPath(path, 5)).toEqual(path);
  });
});

describe('displayAltitude', () => {
  it('exagère altitude et garde', () => {
    expect(displayAltitude(1000, 2, 50)).toBe(2100);
  });

  it('ramène la mer au niveau 0', () => {
    expect(displayAltitude(-300, 2, 50)).toBe(100);
  });
});
