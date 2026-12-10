/**
 * Icônes météo simples (SVG 64 × 64), à la manière des cartes météo grand public.
 * Chaque icône a un contour blanc pour rester lisible sur tous les fonds.
 */
import type { Icone } from './grille';

const SOLEIL = `
  <g stroke="#f4a300" stroke-width="5" stroke-linecap="round">
    <line x1="32" y1="5" x2="32" y2="13"/><line x1="32" y1="51" x2="32" y2="59"/>
    <line x1="5" y1="32" x2="13" y2="32"/><line x1="51" y1="32" x2="59" y2="32"/>
    <line x1="13" y1="13" x2="18.5" y2="18.5"/><line x1="45.5" y1="45.5" x2="51" y2="51"/>
    <line x1="13" y1="51" x2="18.5" y2="45.5"/><line x1="45.5" y1="18.5" x2="51" y2="13"/>
  </g>
  <circle cx="32" cy="32" r="12" fill="#ffc21a" stroke="#f4a300" stroke-width="3"/>`;

const LUNE = `<path d="M40 10a22 22 0 1 0 14 34A18 18 0 0 1 40 10z" fill="#e7ecf5" stroke="#8a97ad" stroke-width="3"/>`;

/** Nuage centré en bas ; `fond` assombrit le nuage (pluie, orage). */
const nuage = (fond: string, trait: string) =>
  `<path d="M18 44h30a10 10 0 0 0 0-20 14 14 0 0 0-26-3 10 10 0 0 0-4 23z"
     fill="${fond}" stroke="${trait}" stroke-width="3" stroke-linejoin="round"/>`;

const NUAGE = nuage('#f3f5f8', '#8a97ad');

const PLUIE = `${nuage('#c9d3e0', '#6c7a90')}
  <g stroke="#2f7de1" stroke-width="4" stroke-linecap="round">
    <line x1="22" y1="50" x2="19" y2="58"/><line x1="33" y1="50" x2="30" y2="58"/>
    <line x1="44" y1="50" x2="41" y2="58"/>
  </g>`;

const ORAGE = `${nuage('#8d97a8', '#4b5566')}
  <path d="M34 40l-9 13h8l-4 10 13-16h-8l5-7z" fill="#ffd400" stroke="#b07c00"
     stroke-width="2" stroke-linejoin="round"/>`;

const VENT = `
  <g fill="none" stroke="#3b6fd8" stroke-width="5" stroke-linecap="round">
    <path d="M6 24h34a7 7 0 1 0-7-7"/>
    <path d="M6 35h44a7 7 0 1 1-7 7"/>
    <path d="M6 46h22"/>
  </g>`;

const DESSINS: Record<Icone, string> = {
  soleil: SOLEIL,
  lune: LUNE,
  nuage: NUAGE,
  pluie: PLUIE,
  orage: ORAGE,
  vent: VENT,
};

export const TAILLE_ICONE = 64;

/** Contour blanc : le dessin est d'abord tracé épaissi en blanc, puis par-dessus en couleur. */
function svg(dessin: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <defs><filter id="c" x="-20%" y="-20%" width="140%" height="140%">
      <feMorphology in="SourceAlpha" operator="dilate" radius="2.5" result="d"/>
      <feFlood flood-color="#fff" flood-opacity="0.95"/><feComposite in2="d" operator="in" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter></defs>
    <g filter="url(#c)">${dessin}</g></svg>`;
}

/** URL `data:` de chaque icône, pour l'`IconLayer` de deck.gl et pour la légende. */
export const URL_ICONES: Record<Icone, string> = Object.fromEntries(
  Object.entries(DESSINS).map(([nom, dessin]) => [
    nom,
    `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(dessin))}`,
  ]),
) as Record<Icone, string>;

export const LIBELLES_ICONES: Record<Icone, string> = {
  orage: 'Orage',
  vent: 'Vent violent',
  pluie: 'Pluie',
  nuage: 'Nuageux',
  soleil: 'Dégagé',
  lune: 'Dégagé (nuit)',
};

/**
 * Sprites « masques » (seule l'opacité compte, la couleur vient de la couche) :
 *  - bouffée de nuage : disque plein au centre, bord flou ;
 *  - halo : lueur qui décroît doucement du centre vers le bord (éclair).
 */
function degrade(arrets: [number, number][]): string {
  const stops = arrets
    .map(([pos, op]) => `<stop offset="${pos}" stop-color="#fff" stop-opacity="${op}"/>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <defs><radialGradient id="g">${stops}</radialGradient></defs>
    <circle cx="64" cy="64" r="64" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const TAILLE_SPRITE = 128;
export const URL_BOUFFEE = degrade([
  [0, 1],
  [0.6, 0.95],
  [0.85, 0.45],
  [1, 0],
]);
export const URL_HALO = degrade([
  [0, 1],
  [0.25, 0.6],
  [0.6, 0.18],
  [1, 0],
]);

/* ------------------------------------------------------------------ */
/* Manche à air (2D, vue de dessus)                                    */
/* ------------------------------------------------------------------ */

export const MANCHE_LARGEUR = 96;
export const MANCHE_HAUTEUR = 40;
/** Pied du mât dans l'icône (px) : c'est ce point qui est posé sur la carte. */
export const MANCHE_ANCRE: [number, number] = [8, 20];

/**
 * Manche à air rouge et blanche, pointée vers la droite (l'icône est ensuite tournée dans le sens
 * du vent), avec `gonflees` bandes sur 5 tendues par le vent. Les bandes suivantes pendent : vues
 * de dessus, elles paraissent tassées et plus étroites, comme une manche qui retombe.
 */
function svgManche(gonflees: number): string {
  const [x0, y0] = MANCHE_ANCRE;
  const pleine = 15; // longueur d'une bande tendue (px)
  const tassee = 4.5; // longueur d'une bande qui pend
  const bandes: string[] = [];
  let x = x0 + 3;
  for (let k = 0; k < 5; k++) {
    const tendue = k < gonflees;
    const l = tendue ? pleine : tassee;
    // Rayon : 12 px à l'entrée, 5 px au bout ; une bande qui pend est plus étroite.
    const r0 = (12 - k * 1.4) * (tendue ? 1 : 0.65);
    const r1 = (12 - (k + 1) * 1.4) * (tendue ? 1 : 0.65);
    const couleur = k % 2 === 0 ? '#de261e' : '#f6f6f6';
    bandes.push(
      `<path d="M${x} ${y0 - r0}L${x + l} ${y0 - r1}L${x + l} ${y0 + r1}L${x} ${y0 + r0}Z" fill="${couleur}"/>`,
    );
    x += l;
  }
  const contour = `M${x0 + 3} ${y0 - 12}L${x} ${y0 - 5}L${x} ${y0 + 5}L${x0 + 3} ${y0 + 12}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${MANCHE_LARGEUR}" height="${MANCHE_HAUTEUR}" viewBox="0 0 ${MANCHE_LARGEUR} ${MANCHE_HAUTEUR}">
    <g stroke="#fff" stroke-width="4" stroke-linejoin="round" fill="none"><path d="${gonflees > 0 ? contour : ''}"/></g>
    ${bandes.join('')}
    <path d="${gonflees > 0 ? contour : ''}" fill="none" stroke="#7a1410" stroke-width="1" stroke-linejoin="round"/>
    <circle cx="${x0}" cy="${y0}" r="4" fill="#3c4048" stroke="#fff" stroke-width="2"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Icônes de manche à air, de 0 à 5 bandes tendues. */
export const URL_MANCHES: string[] = [0, 1, 2, 3, 4, 5].map(svgManche);
