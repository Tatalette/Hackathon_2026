import { describe, expect, it } from 'vitest';
import { FALLBACK_COLOR, hexToRgba, withAlpha } from './color';

describe('hexToRgba', () => {
  it('convertit #rrggbb avec opacité pleine par défaut', () => {
    expect(hexToRgba('#2e7d32')).toEqual([46, 125, 50, 255]);
  });

  it('accepte la forme courte #rgb', () => {
    expect(hexToRgba('#f00')).toEqual([255, 0, 0, 255]);
  });

  it('lit le canal alpha de #rrggbbaa', () => {
    expect(hexToRgba('#00000080')).toEqual([0, 0, 0, 128]);
  });

  it("applique l'opacité demandée", () => {
    expect(hexToRgba('#ffffff', 100)).toEqual([255, 255, 255, 100]);
  });

  it('tolère les espaces et l’absence de #', () => {
    expect(hexToRgba('  1565C0 ')).toEqual([21, 101, 192, 255]);
  });

  it('renvoie la couleur de repli sur une valeur invalide', () => {
    expect(hexToRgba('rouge')).toEqual(FALLBACK_COLOR);
    expect(hexToRgba('#12345')).toEqual(FALLBACK_COLOR);
  });
});

describe('withAlpha', () => {
  it('remplace uniquement l’opacité', () => {
    expect(withAlpha([1, 2, 3, 255], 10)).toEqual([1, 2, 3, 10]);
  });
});
