/**
 * Couches deck.gl de la météo, à l'instant choisi dans le panneau Météo (heures, éventuellement
 * fractionnaires : les champs sont interpolés entre deux heures, l'animation est continue).
 *
 *  - 2D, façon carte météo : fond coloré des rafales, lissé en bicubique (sous le réseau), icônes
 *    d'orage et de vent violent seulement (rien par temps calme), avec la rafale en km/h à côté
 *    quand le vent est violent ;
 *  - 3D, animée : un nuage d'orage sur chaque cellule, qui glisse d'une heure à l'autre, avec
 *    pluie fine et éclairs (l'éclair part d'un point du nuage, l'éclaire de l'intérieur et
 *    illumine les alentours), de fines lignes grises animées là où le vent souffle et la
 *    rafale en blanc, flottant au-dessus du sol, là où il est violent ;
 *  - dans les deux vues : un panneau danger près des lignes et postes HTB exposés à un vent
 *    violent ; en 3D, il flotte et des traits le relient aux ouvrages menacés.
 *
 * `dessous` se dessine avant le réseau, `dessus` après.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Layer } from '@deck.gl/core';
import { TripsLayer } from '@deck.gl/geo-layers';
import {
  BitmapLayer,
  IconLayer,
  LineLayer,
  PathLayer,
  ScatterplotLayer,
  TextLayer,
} from '@deck.gl/layers';
import { CORSE_OUTLINE } from '../map/basemaps/corseOutline';
import { NETWORK_CLEARANCE_M } from '../map/terrain/terrain3d';
import type { ElevationSampler } from '../map/terrain/elevationSampler';
import type { LigneFeature, MeteoGrille, MeteoUiConfig, PosteFeature } from '../types/api';
import type { Rgba } from '../utils/color';
import type { StationNames } from '../utils/placeNames';
import { displayAltitude, distanceKm } from '../utils/terrain';
import {
  type AlerteVent,
  alertesVent,
  libelleAlerte,
  type Menace,
  menacesVent,
  ouvragesHtb,
  RAYON_ALERTE_KM,
} from './danger';
import {
  type CelluleOrage,
  cellulesInterpolees,
  emprise,
  type IconeZone,
  iconesZones,
  imageRafales,
  ventEn,
} from './grille';
import {
  DANGER_HAUTEUR,
  DANGER_LARGEUR,
  TAILLE_ICONE,
  TAILLE_SPRITE,
  URL_BOUFFEE,
  URL_DANGER,
  URL_HALO,
  URL_ICONES,
} from './icones';
import {
  aleatoire,
  avancerFilets,
  type Bouffee,
  couleurFilet,
  creerFilets,
  DUREE_TRACE_S,
  eclair,
  eclairerBouffee,
  type Eclair,
  type Goutte,
  nuage,
  pluie,
  type Point3,
  rayonNuageKm,
  largeurFilet,
  tirageVent,
} from './scene3d';
import { useSol } from './useSol';

export interface MeteoLayers {
  dessous: Layer[];
  dessus: Layer[];
}

const AUCUNE: MeteoLayers = { dessous: [], dessus: [] };
/** Au plus 30 images par seconde pour l'animation 3D. */
const INTERVALLE_IMAGE_MS = 1000 / 30;
/** Éclairs et filets de vent visibles même derrière un relief (comme le réseau). */
const DEVANT = { depthCompare: 'always', depthWriteEnabled: false } as const;
/** Sprites translucides : testés contre le relief, mais sans masquer leurs voisins. */
const TRANSLUCIDE = { depthWriteEnabled: false } as const;
/** Icônes : une par bloc de 3 × 3 mailles (≈ 30 km), sur l'île et à moins de ~10 km des côtes. */
const BLOC_ICONES = 3;
const MARGE_COTE_DEG = 0.1;
/** Fond des rafales : 8 pixels par maille de 0,1° (≈ 1,4 km par pixel). */
const FINESSE_RAFALES = 8;
/** Filets de vent animés (3D) ; pas de filet là où les rafales restent sous cette part du seuil
 * de vigilance. */
const NB_FILETS = 2500;
const PART_VIGILANCE_VENT = 0.7;
/** Longueur de la traînée d'un filet (s) : plus le vent est fort, plus la ligne est longue. */
const TRAINEE_S = 1.4;
/** Hauteurs au-dessus du sol (m réels, avant exagération) des objets flottants en 3D. */
const HAUTEUR_TEXTE_VENT_M = 450;
const HAUTEUR_PANNEAU_M = 900;
/** Texte blanc, sans fond : un fin contour sombre le garde lisible sur les fonds clairs. */
const BLANC: Rgba = [255, 255, 255, 255];
const CONTOUR_TEXTE: Rgba = [16, 24, 38, 210];
const JAUNE_DANGER: Rgba = [255, 196, 0, 235];
/** Même police que les noms de lieux de la carte. */
const POLICE = 'system-ui, sans-serif';

/* ------------------------------------------------------------------ */
/* Icônes sur l'île                                                    */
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

/* ------------------------------------------------------------------ */
/* Animation 3D                                                        */
/* ------------------------------------------------------------------ */

interface LigneVent {
  trace: Point3[];
  instants: number[];
  couleur: Rgba;
  largeur: number;
}

/** Ce qu'il faut dessiner à une image : temps (s) et filets de vent. */
interface Image3D {
  temps: number;
  filets: LigneVent[];
}

/**
 * Boucle d'animation (30 images/s) tant que la 3D météo est affichée : les filets avancent dans le
 * vent de l'instant `t` ; chaque image publie un instantané à dessiner.
 */
function useAnimation3D(
  actif: boolean,
  grille: MeteoGrille | undefined,
  t: number | null,
  exageration: number,
  seuils: MeteoUiConfig['seuils'] | undefined,
  sol: ElevationSampler | null,
): Image3D {
  const [image, setImage] = useState<Image3D>({ temps: 0, filets: [] });
  useEffect(() => {
    if (!actif || !grille || t === null || !seuils) return;
    const rng = aleatoire(1);
    const vigilance = seuils.rafales_kmh.vigilance;
    const seuil = vigilance * PART_VIGILANCE_VENT;
    const vent = (lon: number, lat: number) => ventEn(grille, t, lon, lat);
    const tirer = tirageVent(grille, t, seuil, vigilance);
    const solM = sol ?? (() => 0);
    const filets = creerFilets(NB_FILETS, tirer, solM, exageration, rng);
    let id = 0;
    let dernier = 0;
    // Temps simulé (somme des pas) : traînées et animations gardent la même allure, même quand
    // la machine n'affiche que quelques images par seconde.
    let temps = 0;
    const boucle = (maintenant: number) => {
      id = requestAnimationFrame(boucle);
      if (maintenant - dernier < INTERVALLE_IMAGE_MS) return;
      const dt = dernier === 0 ? 0 : Math.min(0.1, (maintenant - dernier) / 1000);
      dernier = maintenant;
      temps += dt;
      avancerFilets(filets, vent, dt, temps, tirer, solM, exageration, rng, seuil);
      setImage({
        temps,
        filets: filets
          .filter((f) => f.visible && f.trace.length >= 2)
          .map((f) => ({
            trace: [...f.trace],
            instants: [...f.instants],
            couleur: couleurFilet(f, seuils),
            largeur: largeurFilet(f, seuils),
          })),
      });
    };
    id = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(id);
  }, [actif, grille, t, exageration, seuils, sol]);
  return image;
}

/* ------------------------------------------------------------------ */
/* Hook                                                                */
/* ------------------------------------------------------------------ */

/** Réseau HTB pour les panneaux danger. */
export interface ReseauMeteo {
  lignes: readonly LigneFeature[];
  postes: readonly PosteFeature[];
  names: StationNames;
}

/** Couches du panneau danger en 2D : cibles, panneau posé au point le plus exposé, libellé. */
function couchesDanger2D(alertes: AlerteVent[]): Layer[] {
  return [
    new ScatterplotLayer<Menace>({
      id: 'meteo-danger-cibles',
      data: alertes.flatMap((a) => a.menaces),
      getPosition: (m) => [m.lon, m.lat],
      getRadius: 7,
      radiusUnits: 'pixels',
      getFillColor: [255, 196, 0, 70],
      getLineColor: JAUNE_DANGER,
      getLineWidth: 2,
      lineWidthUnits: 'pixels',
      stroked: true,
      pickable: false,
    }),
    new IconLayer<AlerteVent>({
      id: 'meteo-danger',
      data: alertes,
      getPosition: (a) => [a.lon, a.lat],
      getIcon: () => ({
        id: 'danger',
        url: URL_DANGER,
        width: DANGER_LARGEUR,
        height: DANGER_HAUTEUR,
        anchorY: DANGER_HAUTEUR,
      }),
      getSize: 34,
      sizeUnits: 'pixels',
      pickable: false,
    }),
    new TextLayer<AlerteVent>({
      id: 'meteo-danger-texte',
      data: alertes,
      getPosition: (a) => [a.lon, a.lat],
      // Le nom seul : la rafale est déjà écrite à côté des icônes.
      getText: (a) => libelleAlerte(a, false),
      getPixelOffset: [0, 10],
      getAlignmentBaseline: 'top',
      getSize: 12,
      getColor: BLANC,
      fontWeight: 700,
      outlineWidth: 2,
      outlineColor: CONTOUR_TEXTE,
      fontSettings: { sdf: true },
      characterSet: 'auto',
      fontFamily: POLICE,
      pickable: false,
    }),
  ];
}

export function useMeteoLayers(
  grille: MeteoGrille | undefined,
  /** Instant affiché (heures depuis le début de la grille) ; `null` tant qu'il n'est pas posé. */
  t: number | null,
  config: MeteoUiConfig | undefined,
  actif: boolean,
  vue3d: boolean,
  exageration: number,
  /** Vrai si la 3D a son relief : textes, panneaux et filets de vent suivent alors le sol. */
  relief: boolean,
  reseau: ReseauMeteo | null,
): MeteoLayers {
  const pret = actif && grille !== undefined && config !== undefined && t !== null;
  const seuils = config?.seuils;
  const sol = useSol(grille, pret && vue3d && relief);

  // --- Communs aux deux vues : zones (icônes, rafales) et alertes ------
  const zones = useMemo(
    () =>
      pret && grille && seuils && t !== null
        ? iconesZones(grille, t, seuils, BLOC_ICONES, surIle)
        : [],
    [pret, grille, seuils, t],
  );
  const ouvrages = useMemo(
    () => (reseau ? ouvragesHtb(reseau.lignes, reseau.postes, reseau.names) : []),
    [reseau],
  );
  const alertes = useMemo(
    () =>
      pret && grille && seuils && t !== null
        ? alertesVent(menacesVent(grille, t, seuils, ouvrages))
        : [],
    [pret, grille, seuils, t, ouvrages],
  );

  // --- 2D -------------------------------------------------------------
  const couches2d = useMemo<MeteoLayers>(() => {
    if (!pret || vue3d || !grille || !seuils || t === null) return AUCUNE;
    const image = imageRafales(grille, t, seuils, FINESSE_RAFALES);
    // Rien par temps calme : seulement les orages et le vent violent.
    const icones = zones.filter((d) => d.icone === 'orage' || d.icone === 'vent');
    const fortes = zones.filter((d) => d.rafale >= seuils.rafales_kmh.vigilance);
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
          // À droite de l'icône, sans fond.
          getPixelOffset: [21, 0],
          getTextAnchor: 'start',
          getAlignmentBaseline: 'center',
          getSize: 13,
          getColor: BLANC,
          fontWeight: 700,
          outlineWidth: 2,
          outlineColor: CONTOUR_TEXTE,
          fontSettings: { sdf: true },
          characterSet: 'auto',
          fontFamily: POLICE,
          pickable: false,
        }),
        ...couchesDanger2D(alertes),
      ],
    };
  }, [pret, vue3d, grille, seuils, t, zones, alertes]);

  // --- 3D : animée --------------------------------------------------------
  const { temps, filets } = useAnimation3D(pret && vue3d, grille, t, exageration, seuils, sol);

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
    const gouttes: Goutte[] = cellules.flatMap((c, k) =>
      pluie(c, exageration, vents[k] as { u: number; v: number }, temps),
    );

    // Objets flottants : posés à une hauteur fixe au-dessus du sol, avec un léger balancement.
    const altitude = (lon: number, lat: number, hauteurM: number) =>
      displayAltitude(sol ? sol(lon, lat) : 0, exageration, hauteurM);
    const flotte = (phase: number) => Math.sin(temps * 1.3 + phase) * 60 * exageration;
    // Pas de texte de rafale près d'un panneau danger : son libellé donne déjà la rafale.
    const presDunPanneau = (lon: number, lat: number) =>
      alertes.some((a) => distanceKm([a.lon, a.lat], [lon, lat]) < RAYON_ALERTE_KM);
    const textesVent = zones
      .filter((z) => z.rafale >= seuils.rafales_kmh.vigilance && !presDunPanneau(z.lon, z.lat))
      .map((z, n) => ({
        texte: `${z.rafale} km/h`,
        position: [
          z.lon,
          z.lat,
          altitude(z.lon, z.lat, HAUTEUR_TEXTE_VENT_M) + flotte(n),
        ] as Point3,
      }));
    const panneaux = alertes.map((a, n) => ({
      alerte: a,
      position: [
        a.lon,
        a.lat,
        altitude(a.lon, a.lat, HAUTEUR_PANNEAU_M) + flotte(n * 2.1),
      ] as Point3,
    }));
    const cibles = panneaux.flatMap(({ alerte, position }) =>
      alerte.menaces.map((m) => ({
        depart: position,
        cible: [m.lon, m.lat, altitude(m.lon, m.lat, NETWORK_CLEARANCE_M)] as Point3,
      })),
    );
    // Les cibles battent doucement, pour attirer l'œil sur l'ouvrage menacé.
    const pulsation = 1 + 0.35 * (0.5 + 0.5 * Math.sin(temps * 5));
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
        // Vent : fines lignes grises, traces de particules portées par le vent, qui s'estompent.
        new TripsLayer<LigneVent>({
          id: 'meteo-vent-filets',
          data: filets,
          getPath: (f) => f.trace,
          getTimestamps: (f) => f.instants,
          getColor: (f) => f.couleur,
          getWidth: (f) => f.largeur,
          widthUnits: 'pixels',
          currentTime: temps,
          trailLength: Math.min(TRAINEE_S, DUREE_TRACE_S),
          fadeTrail: true,
          capRounded: true,
          jointRounded: true,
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
        new LineLayer<Goutte>({
          id: 'meteo-pluie',
          data: gouttes,
          getSourcePosition: (g) => g.source,
          getTargetPosition: (g) => g.cible,
          // Pluie fine et bleu foncé, qui s'efface en tombant.
          getColor: (g) => [16, 42, 120, Math.round(255 * g.opacite)],
          getWidth: 1.2,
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
        // Rafale du vent violent, en blanc, flottant au-dessus du sol.
        new TextLayer<{ texte: string; position: Point3 }>({
          id: 'meteo-vent-texte',
          data: textesVent,
          getPosition: (d) => d.position,
          getText: (d) => d.texte,
          getSize: 15,
          getColor: BLANC,
          fontWeight: 700,
          outlineWidth: 2,
          outlineColor: CONTOUR_TEXTE,
          fontSettings: { sdf: true },
          characterSet: 'auto',
          fontFamily: POLICE,
          parameters: DEVANT,
          pickable: false,
        }),
        // Panneau danger flottant, relié par des traits aux lignes et postes menacés.
        new PathLayer<{ depart: Point3; cible: Point3 }>({
          id: 'meteo-danger-traits',
          data: cibles,
          getPath: (d) => [d.depart, d.cible],
          getColor: JAUNE_DANGER,
          getWidth: 1.5,
          widthUnits: 'pixels',
          // Face à la caméra : un trait presque vertical reste visible.
          billboard: true,
          parameters: DEVANT,
          pickable: false,
        }),
        new ScatterplotLayer<{ depart: Point3; cible: Point3 }>({
          id: 'meteo-danger-cibles',
          data: cibles,
          getPosition: (d) => d.cible,
          getRadius: 7,
          radiusScale: pulsation,
          radiusUnits: 'pixels',
          getFillColor: [255, 196, 0, 70],
          getLineColor: JAUNE_DANGER,
          getLineWidth: 2,
          lineWidthUnits: 'pixels',
          stroked: true,
          billboard: true,
          parameters: DEVANT,
          pickable: false,
        }),
        new IconLayer<{ alerte: AlerteVent; position: Point3 }>({
          id: 'meteo-danger',
          data: panneaux,
          getPosition: (d) => d.position,
          getIcon: () => ({
            id: 'danger',
            url: URL_DANGER,
            width: DANGER_LARGEUR,
            height: DANGER_HAUTEUR,
            anchorY: DANGER_HAUTEUR,
          }),
          getSize: 40,
          sizeUnits: 'pixels',
          parameters: DEVANT,
          pickable: false,
        }),
        new TextLayer<{ alerte: AlerteVent; position: Point3 }>({
          id: 'meteo-danger-texte',
          data: panneaux,
          getPosition: (d) => d.position,
          getText: (d) => libelleAlerte(d.alerte),
          // Au-dessus du panneau (dont le pied est sur `position`).
          getPixelOffset: [0, -46],
          getAlignmentBaseline: 'bottom',
          getSize: 13,
          getColor: BLANC,
          fontWeight: 700,
          outlineWidth: 2,
          outlineColor: CONTOUR_TEXTE,
          fontSettings: { sdf: true },
          characterSet: 'auto',
          fontFamily: POLICE,
          parameters: DEVANT,
          pickable: false,
        }),
      ],
    };
  }, [pret, vue3d, grille, seuils, t, temps, filets, exageration, couches2d, zones, alertes, sol]);
}
