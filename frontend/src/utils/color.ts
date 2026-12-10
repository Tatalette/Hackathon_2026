/** Couleur au format attendu par deck.gl : [r, g, b, a], composantes 0–255. */
export type Rgba = [number, number, number, number];

/** Couleur de repli si le backend envoie une valeur illisible : gris neutre, bien visible. */
export const FALLBACK_COLOR: Rgba = [128, 128, 128, 255];

/**
 * Convertit `#rgb`, `#rrggbb` ou `#rrggbbaa` en tableau RGBA pour deck.gl.
 * Renvoie `FALLBACK_COLOR` si la chaîne n'est pas reconnue (on n'interrompt pas l'affichage
 * de la carte pour une couleur mal saisie dans la configuration).
 */
export function hexToRgba(hex: string, alpha = 255): Rgba {
  const value = hex.trim().replace(/^#/, '');
  if (!/^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return FALLBACK_COLOR;

  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const channel = (i: number) => parseInt(full.slice(i, i + 2), 16);
  const a = full.length === 8 ? channel(6) : alpha;
  return [channel(0), channel(2), channel(4), a];
}

/** Même couleur avec une opacité différente (0–255). */
export function withAlpha([r, g, b]: Rgba, alpha: number): Rgba {
  return [r, g, b, alpha];
}
