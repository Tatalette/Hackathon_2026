import type { ColorReliefLayerSpecification } from 'maplibre-gl';

/**
 * Couche « masque mer » posée au-dessus de l'ombrage : couleurs opaques sous 0 m, transparente
 * au-dessus. L'ombrage ne reste ainsi visible que sur la terre, et la mer garde un aplat propre
 * (l'ombrage de la bathymétrie, peu précise, produit sinon des stries).
 *
 * @param stops paires [profondeur négative en m, couleur], de la plus profonde à la plus proche de 0.
 */
export function seaMaskLayer(stops: [number, string][]): ColorReliefLayerSpecification {
  return {
    id: 'masque-mer',
    type: 'color-relief',
    source: 'dem',
    paint: {
      'color-relief-color': [
        'interpolate',
        ['linear'],
        ['elevation'],
        ...stops.flat(),
        0,
        'rgba(0,0,0,0)',
      ],
    },
  };
}
