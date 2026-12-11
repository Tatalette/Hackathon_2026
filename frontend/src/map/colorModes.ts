/**
 * Façons de colorer les lignes : par état (défaut, couleurs de `GET /config/ui`), par niveau de
 * tension ou par rafale prévue. Les deux dernières sont choisies par l'assistant Courant ; le
 * backend ne fournit pas (encore) leurs couleurs, d'où les palettes ci-dessous.
 */
import type { UiConfig } from '../types/api';

export type ColorMode = 'etat' | 'tension' | 'vent';

export interface ClasseCouleur {
  label: string;
  color: string;
  /** Tracé en pointillés (liaisons sous-marines). */
  dashed?: boolean;
}

/** Niveaux de tension, du plus élevé au plus bas. Couleurs reprises de la maquette Courant. */
export const TENSIONS: (ClasseCouleur & { kv: number })[] = [
  { kv: 200, label: '200 kV continu (SACOI)', color: '#e8590c' },
  { kv: 150, label: '150 kV vers la Sardaigne (SARCO)', color: '#2e8b57' },
  { kv: 90, label: '90 kV', color: '#0a3d8f' },
];

export const COULEUR_TENSION_INCONNUE = '#7b8794';

export function couleurTension(kv: number): string {
  return TENSIONS.find((t) => t.kv === kv)?.color ?? COULEUR_TENSION_INCONNUE;
}

/** Ligne sans prévision de vent (hors grille, ou prévision non chargée). */
export const COULEUR_VENT_INCONNU = '#9aa5b1';

const VENT_COULEURS = ['#f7b58f', '#f08a4b', '#d9580d', '#8f3204'] as const;
/** Sous ce seuil (km/h), la rafale est jugée faible. */
const VENT_FAIBLE_KMH = 50;

/** Classes de rafales, bornées par les seuils de vigilance et critique du backend. */
export function classesVent(config: UiConfig): (ClasseCouleur & { min: number })[] {
  const { vigilance, critique } = config.meteo.seuils.rafales_kmh;
  return [
    { min: -Infinity, label: `< ${VENT_FAIBLE_KMH} km/h`, color: VENT_COULEURS[0] },
    {
      min: VENT_FAIBLE_KMH,
      label: `${VENT_FAIBLE_KMH} – ${vigilance} km/h`,
      color: VENT_COULEURS[1],
    },
    {
      min: vigilance,
      label: `${vigilance} – ${critique} km/h (vigilance)`,
      color: VENT_COULEURS[2],
    },
    { min: critique, label: `≥ ${critique} km/h (critique)`, color: VENT_COULEURS[3] },
  ];
}

export function couleurVent(rafale: number | undefined, config: UiConfig): string {
  if (rafale === undefined) return COULEUR_VENT_INCONNU;
  const classes = classesVent(config);
  let couleur = COULEUR_VENT_INCONNU;
  for (const c of classes) if (rafale >= c.min) couleur = c.color;
  return couleur;
}

/** Légende des lignes selon le mode : nomenclature du backend, tensions ou classes de rafales. */
export function classesLignes(mode: ColorMode, config: UiConfig): ClasseCouleur[] {
  if (mode === 'tension') {
    return [
      ...TENSIONS,
      { label: 'Pointillés : tronçon sous-marin', color: '#5f6b76', dashed: true },
    ];
  }
  if (mode === 'vent') {
    return [...classesVent(config), { label: 'Pas de prévision', color: COULEUR_VENT_INCONNU }];
  }
  // En service : jaune, puis dégradé selon la charge recalculée jusqu'au rouge (surcharge).
  const [enService, ...autres] = Object.values(config.states);
  const charge: ClasseCouleur = {
    label: 'En service, de plus en plus chargée (rouge : surcharge, la ligne déclenche)',
    color: `linear-gradient(90deg, ${config.states.disponible.color}, ${config.states.special.color}, ${config.states.indisponible.color})`,
  };
  return enService ? [enService, charge, ...autres] : autres;
}
