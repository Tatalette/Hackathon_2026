/**
 * Construction des réponses à partir des données de la carte : texte, liste de lignes et action
 * sur la carte. Tous les chiffres sont calculés ici. Fonctions pures, testées.
 */
import type {
  EtatLigne,
  LigneFeature,
  NetworkState,
  PosteFeature,
  UiConfig,
} from '../../types/api';
import { CORSE_BOUNDS, boundsOf } from '../../utils/geo';
import { type Commune, type StationNames, distanceKm, ligneLabel } from '../../utils/placeNames';
import { formatHour, formatShortDate, parseIso } from '../../utils/time';
import type { ElementListe, Emprise, FiltreCarte, Intention, ReponseCourant } from './spec';

/** Espace insécable : avant « ? : ; » et entre un nombre et son unité. */
const NB = ' ';

/** Données de la carte au moment de la question. */
export interface ContexteCarte {
  config: UiConfig;
  lignes: LigneFeature[];
  postes: PosteFeature[];
  names: StationNames;
  /** État du réseau à la date de la timeline ; absent tant qu'il n'est pas chargé. */
  state: NetworkState | undefined;
}

/** Prévision de vent, ramenée à une rafale maximale par ligne. */
export interface DonneesVent {
  rafales: Map<string, number>;
  /** Jour couvert, `AAAA-MM-JJ`. */
  jour: string;
  modele: string;
}

export const RELANCES = {
  reseau: `Montre-moi le réseau haute tension`,
  vent: `Et le vent de demain${NB}?`,
  etat: `Des lignes hors service${NB}?`,
  lieu: `Les lignes autour de Corte`,
} as const;

/** Rayon de la zone autour d'une commune citée. */
const RAYON_ZONE_KM = 20;
/** Marge autour d'une emprise réduite à un point (degrés). */
const MARGE_DEG = 0.08;

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) =>
  `${n}${NB}${n > 1 ? motPluriel : mot}`;

/** « de Corte », « d’Ajaccio » */
export function de(nom: string): string {
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(nom) ? `d’${nom}` : `de ${nom}`;
}

/** « a, b et c » */
function enumerer(mots: string[]): string {
  if (mots.length <= 1) return mots.join('');
  return `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}`;
}

function emprise(lignes: LigneFeature[], postes: PosteFeature[] = []): Emprise | null {
  const coords = [
    ...lignes.flatMap((l) => l.geometry.coordinates),
    ...postes.map((p) => p.geometry.coordinates),
  ];
  if (coords.length === 0) return null;
  const [[w, s], [e, n]] = boundsOf(coords);
  return [
    [w - MARGE_DEG, s - MARGE_DEG],
    [e + MARGE_DEG, n + MARGE_DEG],
  ];
}

/** Garde ces lignes, leurs postes d'extrémité et les postes donnés ; le reste quitte la carte. */
function filtreDe(lignes: LigneFeature[], postes: PosteFeature[] = []): FiltreCarte {
  const ids = new Set(postes.map((p) => p.properties.id));
  for (const l of lignes) {
    ids.add(l.properties.poste_a);
    ids.add(l.properties.poste_b);
  }
  return { lignes: lignes.map((l) => l.properties.id), postes: [...ids] };
}

const libelleLigne = (l: LigneFeature, names: StationNames) =>
  ligneLabel(l.properties.poste_a, l.properties.poste_b, names) +
  (l.properties.circuit ? ` (${l.properties.circuit})` : '');

const libelleLiaison = (l: LigneFeature, names: StationNames) =>
  ligneLabel(l.properties.poste_a, l.properties.poste_b, names);

/** Regroupe les circuits A / B d'une même liaison. */
function parLiaison(lignes: LigneFeature[]): Map<string, LigneFeature[]> {
  const groupes = new Map<string, LigneFeature[]>();
  for (const l of lignes) {
    const groupe = groupes.get(l.properties.liaison) ?? [];
    groupe.push(l);
    groupes.set(l.properties.liaison, groupe);
  }
  return groupes;
}

/** Postes à moins de 20 km de la commune (au moins le plus proche) et lignes qui les touchent. */
export function zoneAutour(commune: Commune, ctx: ContexteCarte) {
  const distances = ctx.postes.map((p) => ({
    poste: p,
    km: distanceKm(
      commune.lat,
      commune.lon,
      p.geometry.coordinates[1] ?? 0,
      p.geometry.coordinates[0] ?? 0,
    ),
  }));
  let proches = distances.filter((d) => d.km <= RAYON_ZONE_KM);
  if (proches.length === 0 && distances.length > 0) {
    proches = [distances.reduce((a, b) => (b.km < a.km ? b : a))];
  }
  const ids = new Set(proches.map((d) => d.poste.properties.id));
  return {
    postes: proches.map((d) => d.poste),
    lignes: ctx.lignes.filter(
      (l) => ids.has(l.properties.poste_a) || ids.has(l.properties.poste_b),
    ),
  };
}

function dateEtat(state: NetworkState): string {
  const ms = parseIso(state.datetime);
  return `le ${formatShortDate(ms)} à ${formatHour(ms)}`;
}

/* ------------------------------------------------------------------ */
/* Réponses                                                            */
/* ------------------------------------------------------------------ */

export function reponseReseau(ctx: ContexteCarte): ReponseCourant {
  const parTension = new Map<number, Set<string>>();
  for (const l of ctx.lignes) {
    const set = parTension.get(l.properties.tension_kv) ?? new Set<string>();
    set.add(l.properties.liaison);
    parTension.set(l.properties.tension_kv, set);
  }
  const niveaux = [...parTension.entries()]
    .sort(([a], [b]) => b - a)
    .map(([kv, liaisons]) => `${pluriel(liaisons.size, 'liaison')} ${kv}${NB}kV`);

  return {
    intention: 'reseau',
    titre: 'Réseau haute tension de Corse',
    reponse:
      `${enumerer(niveaux)} relient ${pluriel(ctx.postes.length, 'poste')}. ` +
      `La liaison SACOI (200${NB}kV continu) traverse l’île du nord au sud, de l’Italie à la ` +
      `Sardaigne${NB}; SARCO (150${NB}kV) la relie aussi à la Sardaigne.`,
    relances: [RELANCES.vent, RELANCES.etat],
    source:
      `Réseau : données EDF anonymisées, postes nommés d’après la commune la plus proche. ` +
      'SACOI et SARCO : tracés indicatifs.',
    carte: { couleurs: 'tension', surbrillance: [], cadrage: CORSE_BOUNDS, filtre: null },
  };
}

export function reponseEtat(ctx: ContexteCarte, commune: Commune | null): ReponseCourant {
  const zone = commune ? zoneAutour(commune, ctx) : null;
  const lignes = zone?.lignes ?? ctx.lignes;
  const ou = commune ? ` autour ${de(commune.name)}` : '';
  const titre = `État du réseau${ou}`;
  if (!ctx.state) {
    return {
      intention: 'etat',
      titre,
      reponse: `L’état du réseau n’est pas encore chargé. Réessayez dans un instant.`,
      relances: [RELANCES.reseau],
      carte: null,
    };
  }

  const etats = new Map<string, EtatLigne>(ctx.state.lignes.map((l) => [l.id, l.etat]));
  const horsService = lignes.filter(
    (l) => (etats.get(l.properties.id) ?? 'disponible') !== 'disponible',
  );
  const quand = dateEtat(ctx.state);
  const Quand = quand.charAt(0).toUpperCase() + quand.slice(1);
  const relances = [RELANCES.vent, commune ? RELANCES.reseau : RELANCES.lieu];
  const source = 'État du réseau à la date choisie sur la timeline.';

  if (horsService.length === 0) {
    return {
      intention: 'etat',
      titre,
      reponse: `${Quand}, toutes les lignes${ou} sont en service.`,
      relances,
      source,
      carte: {
        couleurs: 'etat',
        surbrillance: [],
        cadrage: zone ? emprise(zone.lignes, zone.postes) : null,
        filtre: zone ? filtreDe(zone.lignes, zone.postes) : null,
      },
    };
  }

  const noms = [...new Set(horsService.map((l) => libelleLiaison(l, ctx.names)))];
  return {
    intention: 'etat',
    titre,
    reponse:
      `${Quand}, ${pluriel(horsService.length, 'ligne')}${ou} ${horsService.length > 1 ? 'sont' : 'est'} ` +
      `hors service${NB}: ${enumerer(noms.slice(0, 3))}${noms.length > 3 ? '…' : ''}.`,
    liste: {
      titre: 'Lignes hors service',
      elements: horsService.map((l) => ({
        id: l.properties.id,
        libelle: libelleLigne(l, ctx.names),
        valeur: ctx.config.states[etats.get(l.properties.id) ?? 'disponible'].label,
      })),
    },
    relances,
    source,
    carte: {
      couleurs: 'etat',
      surbrillance: horsService.map((l) => l.properties.id),
      cadrage: emprise(horsService),
      // Autour d'une commune, toute la zone reste (les couleurs montrent l'état) ; sinon,
      // seules les lignes hors service.
      filtre: zone ? filtreDe(zone.lignes, zone.postes) : filtreDe(horsService),
    },
  };
}

export function reponseVent(
  ctx: ContexteCarte,
  vent: DonneesVent | null,
  commune: Commune | null,
): ReponseCourant {
  const zone = commune ? zoneAutour(commune, ctx) : null;
  const ou = commune ? ` autour ${de(commune.name)}` : '';
  const titre = `Vent de demain sur les lignes${ou}`;
  if (!vent || vent.rafales.size === 0) {
    return {
      intention: 'vent',
      titre,
      reponse: 'Les prévisions de vent ne sont pas disponibles pour le moment.',
      relances: [RELANCES.reseau, RELANCES.etat],
      carte: null,
    };
  }

  const { vigilance, critique } = ctx.config.meteo.seuils.rafales_kmh;
  // Une liaison prend la rafale maximale de ses circuits.
  const liaisons = [...parLiaison(zone?.lignes ?? ctx.lignes).values()]
    .map((circuits) => ({
      circuits,
      nom: libelleLiaison(circuits[0] as LigneFeature, ctx.names),
      g: Math.max(...circuits.map((c) => vent.rafales.get(c.properties.id) ?? -Infinity)),
    }))
    .filter((l) => l.g > -Infinity)
    .sort((a, b) => b.g - a.g);

  const critiques = liaisons.filter((l) => l.g >= critique);
  const exposees = liaisons.filter((l) => l.g >= vigilance);
  const premiere = liaisons[0];

  let reponse: string;
  if (critiques.length > 0) {
    reponse =
      `Demain, les rafales atteignent ${critique}${NB}km/h ou plus sur ` +
      `${pluriel(critiques.length, 'liaison')}${ou}${NB}: ${enumerer(critiques.slice(0, 3).map((l) => l.nom))}` +
      `${critiques.length > 3 ? '…' : ''}.`;
  } else if (exposees.length > 0) {
    reponse =
      `Demain, aucune liaison${ou} n’atteint ${critique}${NB}km/h, mais ` +
      `${pluriel(exposees.length, 'liaison')} ${exposees.length > 1 ? 'atteignent' : 'atteint'} le seuil ` +
      `de vigilance (${vigilance}${NB}km/h).`;
  } else if (premiere) {
    reponse =
      `Demain, pas de rafale forte attendue${ou}${NB}: ${premiere.g}${NB}km/h au plus, ` +
      `sur ${premiere.nom}.`;
  } else {
    reponse = `Aucune ligne${ou} n’est couverte par la prévision.`;
  }

  const jour = new Date(`${vent.jour}T12:00:00`);
  const jourTexte = jour.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  const elements: ElementListe[] = liaisons.slice(0, 5).map((l) => ({
    id: (l.circuits[0] as LigneFeature).properties.id,
    libelle: l.nom,
    valeur: `${l.g}${NB}km/h`,
  }));
  const misesEnAvant = exposees.flatMap((l) => l.circuits);

  return {
    intention: 'vent',
    titre,
    reponse,
    liste: elements.length ? { titre: 'Rafales maximales prévues', elements } : undefined,
    relances: [RELANCES.etat, RELANCES.reseau],
    source: `Prévision ${vent.modele}, rafales à 10${NB}m, maximum sur la journée du ${jourTexte}.`,
    carte: {
      couleurs: 'vent',
      surbrillance: misesEnAvant.map((l) => l.properties.id),
      cadrage: emprise(misesEnAvant) ?? (zone ? emprise(zone.lignes, zone.postes) : CORSE_BOUNDS),
      // Autour d'une commune, toute la zone ; sinon, les lignes exposées s'il y en a.
      filtre: zone
        ? filtreDe(zone.lignes, zone.postes)
        : misesEnAvant.length
          ? filtreDe(misesEnAvant)
          : null,
    },
  };
}

export function reponseLieu(ctx: ContexteCarte, commune: Commune): ReponseCourant {
  const zone = zoneAutour(commune, ctx);
  const etats = new Map<string, EtatLigne>(ctx.state?.lignes.map((l) => [l.id, l.etat]));
  const etatDe = (l: LigneFeature) => etats.get(l.properties.id) ?? 'disponible';
  const horsService = zone.lignes.filter((l) => etatDe(l) !== 'disponible').length;
  const bilan = !ctx.state
    ? ''
    : horsService === 0
      ? `, toutes en service ${dateEtat(ctx.state)}`
      : `, dont ${horsService} hors service ${dateEtat(ctx.state)}`;

  return {
    intention: 'lieu',
    titre: `Le réseau autour ${de(commune.name)}`,
    reponse:
      `Autour ${de(commune.name)}${NB}: ${pluriel(zone.postes.length, 'poste')} et ` +
      `${pluriel(zone.lignes.length, 'ligne')}${bilan}.`,
    liste: zone.lignes.length
      ? {
          titre: 'Lignes de la zone',
          elements: zone.lignes.map((l) => ({
            id: l.properties.id,
            libelle: libelleLigne(l, ctx.names),
            valeur: ctx.config.states[etatDe(l)].label,
          })),
        }
      : undefined,
    relances: [RELANCES.vent, RELANCES.reseau],
    source: `Postes à moins de ${RAYON_ZONE_KM}${NB}km ${de(commune.name)} (position approximative).`,
    carte: {
      couleurs: 'etat',
      // Le filtre isole déjà la zone : pas de halo en plus.
      surbrillance: [],
      cadrage: emprise(zone.lignes, zone.postes),
      filtre: filtreDe(zone.lignes, zone.postes),
    },
  };
}

export function reponseInconnue(): ReponseCourant {
  return {
    intention: 'inconnu',
    titre: 'Je ne sais pas encore répondre à cela',
    reponse:
      'Sur la carte, je peux montrer le réseau haute tension, le vent prévu demain sur les lignes, ' +
      `les lignes hors service, ou le réseau autour d’une commune. ` +
      'Je peux aussi piloter la simulation : ajouter un poste, un groupe électrogène, ' +
      'ou entrer en mode simulation.',
    relances: [RELANCES.reseau, RELANCES.etat, 'Lance la simulation'],
    carte: null,
  };
}

export function construireReponse(
  intention: Intention,
  ctx: ContexteCarte,
  options: { commune: Commune | null; vent: DonneesVent | null },
): ReponseCourant {
  switch (intention) {
    case 'reseau':
      return reponseReseau(ctx);
    case 'etat':
      return reponseEtat(ctx, options.commune);
    case 'vent':
      return reponseVent(ctx, options.vent, options.commune);
    case 'lieu':
      return options.commune ? reponseLieu(ctx, options.commune) : reponseReseau(ctx);
    default:
      return reponseInconnue();
  }
}
