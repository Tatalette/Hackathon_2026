/**
 * Couches deck.gl de la météo, à l'instant choisi dans le panneau Météo (heures, éventuellement
 * fractionnaires : les champs sont interpolés entre deux heures, l'animation est continue).
 *
 *  - 2D, façon carte météo : fond coloré des rafales, lissé en bicubique (sous le réseau), icônes
 *    simples (orage, vent violent, pluie, nuages, soleil ou lune) avec la rafale en km/h quand elle
 *    dépasse le seuil de vigilance, et manches à air rouge et blanc tournées dans le sens du vent,
 *    d'autant plus tendues que le vent est fort ;
 *  - 3D, animée : un nuage d'orage fin et translucide sur chaque cellule, qui glisse d'une heure à
 *    l'autre, avec pluie fine et éclairs (l'éclair part d'un point du nuage, l'éclaire de
 *    l'intérieur et illumine les alentours), et le vent rendu par de la poussière qu'il soulève.
 *
 * `dessous` se dessine avant le réseau, `dessus` après.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Layer } from '@deck.gl/core';
import {
  BitmapLayer,
  IconLayer,
  LineLayer,
  PathLayer,
  ScatterplotLayer,
  TextLayer,
} from '@deck.gl/layers';
import { CORSE_OUTLINE } from '../map/basemaps/corseOutline';
import type { MeteoGrille, MeteoUiConfig } from '../types/api';
import type { Rgba } from '../utils/color';
import {
  type CelluleOrage,
  cellulesInterpolees,
  emprise,
  type IconeZone,
  iconesZones,
  imageRafales,
  type Manche,
  manches,
  ventEn,
} from './grille';
import {
  MANCHE_ANCRE,
  MANCHE_HAUTEUR,
  MANCHE_LARGEUR,
  TAILLE_ICONE,
  TAILLE_SPRITE,
  URL_BOUFFEE,
  URL_HALO,
  URL_ICONES,
  URL_MANCHES,
} from './icones';
import {
  aleatoire,
  avancerPoussieres,
  type Bouffee,
  couleurPoussiere,
  creerPoussieres,
  eclair,
  eclairerBouffee,
  type Eclair,
  type Goutte,
  nuage,
  pluie,
  type Point3,
  rayonNuageKm,
  taillePoussiere,
} from './scene3d';

export interface MeteoLayers {
  dessous: Layer[];
  dessus: Layer[];
}

const AUCUNE: MeteoLayers = { dessous: [], dessus: [] };
/** Au plus 30 images par seconde pour l'animation 3D. */
const INTERVALLE_IMAGE_MS = 1000 / 30;
/** Éclairs et poussière visibles même derrière un relief (comme le réseau). */
const DEVANT = { depthCompare: 'always', depthWriteEnabled: false } as const;
/** Sprites translucides : testés contre le relief, mais sans masquer leurs voisins. */
const TRANSLUCIDE = { depthWriteEnabled: false } as const;
/** Icônes : une par bloc de 3 × 3 mailles (≈ 30 km), sur l'île et à moins de ~10 km des côtes. */
const BLOC_ICONES = 3;
const MARGE_COTE_DEG = 0.1;
/** Fond des rafales : 8 pixels par maille de 0,1° (≈ 1,4 km par pixel). */
const FINESSE_RAFALES = 8;
/** Manches à air : une tous les 0,3° (≈ 30 km) sur l'île, à mi-chemin entre les icônes. */
const PAS_MANCHES_DEG = 0.3;
const DECALAGE_MANCHES_DEG = 0.25;
/** Grains de poussière soulevés par le vent (3D). */
const NB_POUSSIERES = 3500;

/* ------------------------------------------------------------------ */
/* Icônes et manches sur l'île                                         */
/* ------------------------------------------------------------------ */

const CONTOUR = (CORSE_OUTLINE.geometry.coordinates[0] ?? []) as [number, number][];

function dansContour(lon: number, lat: number): boolean {
  let dedans = false;
  for (let i = 0, j = CONTOUR.length - 1; i < CONTOUR.length; j = i++) {
    const [xi, yi] = CONTOUR[i] as [number, number];
    const [xj, yj] = CONTOUR[j] as [number, number];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

function surIle(lon: number, lat: number): boolean {
  return (
    dansContour(lon, lat) || CONTOUR.some(([x, y]) => Math.hypot(x - lon, y - lat) < MARGE_COTE_DEG)
  );
}

/** Emplacements des manches à air : grille régulière décalée par rapport aux icônes, sur l'île. */
function emplacementsManches(g: MeteoGrille): [number, number][] {
  const lat0 = (g.lats[0] ?? 0) + DECALAGE_MANCHES_DEG;
  const lon0 = (g.lons[0] ?? 0) + DECALAGE_MANCHES_DEG;
  const latN = g.lats[g.lats.length - 1] ?? 0;
  const lonN = g.lons[g.lons.length - 1] ?? 0;
  const points: [number, number][] = [];
  for (let lat = lat0; lat < latN; lat += PAS_MANCHES_DEG)
    for (let lon = lon0; lon < lonN; lon += PAS_MANCHES_DEG)
      if (dansContour(lon, lat)) points.push([lon, lat]);
  return points;
}

/* ------------------------------------------------------------------ */
/* Animation 3D                                                        */
/* ------------------------------------------------------------------ */

interface Grain {
  traine: Point3[];
  couleur: Rgba;
  taille: number;
}

/** Ce qu'il faut dessiner à une image : temps (s) et grains de poussière. */
interface Image3D {
  temps: number;
  grains: Grain[];
}

/**
 * Boucle d'animation (30 images/s) tant que la 3D météo est affichée : la poussière avance dans le
 * vent de l'instant `t` ; chaque image publie un instantané à dessiner.
 */
function useAnimation3D(
  actif: boolean,
  grille: MeteoGrille | undefined,
  t: number | null,
  exageration: number,
  seuils: MeteoUiConfig['seuils'] | undefined,
): Image3D {
  const [image, setImage] = useState<Image3D>({ temps: 0, grains: [] });
  useEffect(() => {
    if (!actif || !grille || t === null || !seuils) return;
    const zone = emprise(grille);
    const rng = aleatoire(1);
    const vigilance = seuils.rafales_kmh.vigilance;
    const vent = (lon: number, lat: number) => ventEn(grille, t, lon, lat);
    const grains = creerPoussieres(
      NB_POUSSIERES,
      zone,
      exageration,
      rng,
      (lon, lat) => vent(lon, lat)?.rafale ?? 0,
      vigilance,
    );
    let id = 0;
    let dernier = 0;
    const debut = performance.now();
    const boucle = (maintenant: number) => {
      id = requestAnimationFrame(boucle);
      if (maintenant - dernier < INTERVALLE_IMAGE_MS) return;
      const dt = dernier === 0 ? 0 : Math.min(0.1, (maintenant - dernier) / 1000);
      dernier = maintenant;
      avancerPoussieres(grains, vent, dt, zone, exageration, rng, vigilance);
      setImage({
        temps: (maintenant - debut) / 1000,
        grains: grains.map((p) => ({
          traine: [...p.traine],
          couleur: couleurPoussiere(p, seuils),
          taille: taillePoussiere(p, seuils),
        })),
      });
    };
    id = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(id);
  }, [actif, grille, t, exageration, seuils]);
  return image;
}

/* ------------------------------------------------------------------ */
/* Hook                                                                */
/* ------------------------------------------------------------------ */

export function useMeteoLayers(
  grille: MeteoGrille | undefined,
  /** Instant affiché (heures depuis le début de la grille) ; `null` tant qu'il n'est pas posé. */
  t: number | null,
  config: MeteoUiConfig | undefined,
  actif: boolean,
  vue3d: boolean,
  exageration: number,
): MeteoLayers {
  const pret = actif && grille !== undefined && config !== undefined && t !== null;
  const seuils = config?.seuils;

  // --- 2D -------------------------------------------------------------
  const couches2d = useMemo<MeteoLayers>(() => {
    if (!pret || vue3d || !grille || !seuils || t === null) return AUCUNE;
    const image = imageRafales(grille, t, seuils, FINESSE_RAFALES);
    const icones = iconesZones(grille, t, seuils, BLOC_ICONES, surIle);
    const fortes = icones.filter((d) => d.rafale >= seuils.rafales_kmh.vigilance);
    return {
      dessous: [
        new BitmapLayer({
          id: 'meteo-rafales',
          image: new ImageData(image.data, image.width, image.height),
          bounds: emprise(grille),
          // Image déjà lissée (bicubique) ; le filtrage linéaire adoucit encore les pixels.
          textureParameters: { minFilter: 'linear', magFilter: 'linear' },
          pickable: false,
        }),
      ],
      dessus: [
        new IconLayer<IconeZone>({
          id: 'meteo-icones',
          data: icones,
          getPosition: (d) => [d.lon, d.lat],
          getIcon: (d) => ({
            id: d.icone,
            url: URL_ICONES[d.icone],
            width: TAILLE_ICONE,
            height: TAILLE_ICONE,
          }),
          getSize: 36,
          sizeUnits: 'pixels',
          pickable: false,
        }),
        new TextLayer<IconeZone>({
          id: 'meteo-rafales-texte',
          data: fortes,
          getPosition: (d) => [d.lon, d.lat],
          getText: (d) => `${d.rafale} km/h`,
          getPixelOffset: [0, 25],
          getSize: 11,
          getColor: [40, 40, 40, 255],
          fontWeight: 700,
          outlineWidth: 3,
          outlineColor: [255, 255, 255, 230],
          fontSettings: { sdf: true },
          characterSet: 'auto',
          pickable: false,
        }),
        new IconLayer<Manche>({
          id: 'meteo-manches',
          data: manches(grille, t, seuils, emplacementsManches(grille)),
          getPosition: (m) => [m.lon, m.lat],
          getIcon: (m) => ({
            id: `manche-${m.bandes}`,
            url: URL_MANCHES[m.bandes] ?? '',
            width: MANCHE_LARGEUR,
            height: MANCHE_HAUTEUR,
            anchorX: MANCHE_ANCRE[0],
            anchorY: MANCHE_ANCRE[1],
          }),
          getAngle: (m) => m.angle,
          getSize: 30,
          sizeUnits: 'pixels',
          pickable: false,
        }),
      ],
    };
  }, [pret, vue3d, grille, seuils, t]);

  // --- 3D : animée --------------------------------------------------------
  const { temps, grains } = useAnimation3D(pret && vue3d, grille, t, exageration, seuils);

  return useMemo<MeteoLayers>(() => {
    if (!pret || !vue3d || !grille || !seuils || t === null) return couches2d;
    const cellules = cellulesInterpolees(grille, t, seuils);
    const vents = cellules.map((c) => ventEn(grille, t, c.lon, c.lat) ?? { u: 0, v: 0 });

    const eclairs: (Eclair & { rayonKm: number })[] = [];
    const parCellule = cellules.map((c: CelluleOrage) => {
      const e = eclair(c, exageration, temps);
      if (e) eclairs.push({ ...e, rayonKm: rayonNuageKm(c) });
      return e;
    });
    const bouffees = cellules.flatMap((c, k) =>
      nuage(c, exageration).map((b) => ({ b, k, rayonKm: rayonNuageKm(c) })),
    );
    const gouttes: (Goutte & { grele: boolean })[] = cellules.flatMap((c, k) =>
      // Sous un orage de grêle, un grêlon pour quatre gouttes : le reste est de la pluie.
      pluie(c, exageration, vents[k] as { u: number; v: number }, temps).map((g, i) => ({
        ...g,
        grele: c.grele && i % 5 === 0,
      })),
    );
    const cleFlash = eclairs.map((e) => `${e.origine.join()}:${e.intensite}`).join(',');
    const chemins = eclairs.flatMap((e) =>
      e.chemins.map((chemin, n) => ({ chemin, intensite: e.intensite, tronc: n === 0 })),
    );
    const sprite = (url: string) => ({
      id: url === URL_HALO ? 'halo' : 'bouffee',
      url,
      width: TAILLE_SPRITE,
      height: TAILLE_SPRITE,
      mask: true,
    });

    return {
      dessous: [],
      dessus: [
        // Poussière soulevée par le vent : courte traînée et grain.
        new PathLayer<Grain>({
          id: 'meteo-poussiere-traine',
          data: grains,
          getPath: (g) => g.traine,
          getColor: (g) => [
            g.couleur[0],
            g.couleur[1],
            g.couleur[2],
            Math.round(g.couleur[3] * 0.45),
          ],
          getWidth: (g) => g.taille * 0.8,
          widthUnits: 'pixels',
          capRounded: true,
          parameters: DEVANT,
          pickable: false,
        }),
        new ScatterplotLayer<Grain>({
          id: 'meteo-poussiere',
          data: grains,
          getPosition: (g) => g.traine[g.traine.length - 1] ?? [0, 0, 0],
          getFillColor: (g) => g.couleur,
          getRadius: (g) => g.taille,
          radiusUnits: 'pixels',
          billboard: true,
          parameters: DEVANT,
          pickable: false,
        }),
        // Lueur au sol, à l'impact de la foudre.
        new IconLayer<Eclair & { rayonKm: number }>({
          id: 'meteo-eclairs-sol',
          data: eclairs,
          getPosition: (e) => e.impact,
          getIcon: () => sprite(URL_HALO),
          getSize: (e) => e.rayonKm * 1400,
          sizeUnits: 'meters',
          getColor: (e) => [225, 235, 255, Math.round(200 * e.intensite)],
          alphaCutoff: 0,
          parameters: DEVANT,
          pickable: false,
        }),
        // Halo : la lumière de l'éclair déborde tout autour du nuage.
        new IconLayer<Eclair & { rayonKm: number }>({
          id: 'meteo-eclairs-halo',
          data: eclairs,
          getPosition: (e) => e.origine,
          getIcon: () => sprite(URL_HALO),
          getSize: (e) => e.rayonKm * 5200,
          sizeUnits: 'meters',
          getColor: (e) => [205, 218, 255, Math.round(170 * e.intensite)],
          // Sans seuil d'opacité : le dégradé s'éteint sans bord visible.
          alphaCutoff: 0,
          parameters: TRANSLUCIDE,
          pickable: false,
        }),
        new IconLayer<{ b: Bouffee; k: number; rayonKm: number }>({
          id: 'meteo-nuages',
          data: bouffees,
          getPosition: ({ b }) => b.position,
          getIcon: () => sprite(URL_BOUFFEE),
          getSize: ({ b }) => b.tailleM,
          sizeUnits: 'meters',
          getColor: ({ b, k, rayonKm }) => eclairerBouffee(b, parCellule[k] ?? null, rayonKm),
          alphaCutoff: 0,
          parameters: TRANSLUCIDE,
          pickable: false,
          updateTriggers: { getColor: cleFlash },
        }),
        new LineLayer<Goutte & { grele: boolean }>({
          id: 'meteo-pluie',
          data: gouttes,
          getSourcePosition: (g) => g.source,
          getTargetPosition: (g) => g.cible,
          // Pluie fine et bleu foncé ; grêle en blanc. La goutte s'efface en tombant.
          getColor: (g) =>
            g.grele
              ? [235, 240, 250, Math.round(230 * g.opacite)]
              : [16, 42, 120, Math.round(255 * g.opacite)],
          getWidth: (g) => (g.grele ? 1.6 : 1.2),
          widthUnits: 'pixels',
          // Dessinée après le nuage translucide : vue de haut, le rideau de pluie reste visible.
          parameters: DEVANT,
          pickable: false,
        }),
        new PathLayer<{ chemin: Point3[]; intensite: number; tronc: boolean }>({
          id: 'meteo-eclairs-lueur',
          data: chemins,
          getPath: (e) => e.chemin,
          getColor: (e) => [180, 195, 255, Math.round((e.tronc ? 140 : 80) * e.intensite)],
          getWidth: (e) => (e.tronc ? 20 : 10),
          widthUnits: 'pixels',
          parameters: DEVANT,
          pickable: false,
        }),
        new PathLayer<{ chemin: Point3[]; intensite: number; tronc: boolean }>({
          id: 'meteo-eclairs',
          data: chemins,
          getPath: (e) => e.chemin,
          getColor: (e) => [255, 255, 245, Math.round(255 * e.intensite)],
          getWidth: (e) => (e.tronc ? 4 : 2),
          widthUnits: 'pixels',
          jointRounded: true,
          parameters: DEVANT,
          pickable: false,
        }),
      ],
    };
  }, [pret, vue3d, grille, seuils, t, temps, grains, exageration, couches2d]);
}
