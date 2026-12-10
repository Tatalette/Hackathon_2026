/**
 * Types du contrat HTTP avec le backend FastAPI.
 *
 * Source : `docs/conception.md` (branche backend), section « Contrat JSON des endpoints ».
 * Dès que le backend publie son OpenAPI, `npm run gen:types` produit `openapi.gen.ts` ;
 * ces alias pourront alors pointer vers `components['schemas'][...]` sans toucher au reste du code.
 */
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';

/** Date-heure ISO 8601 sans fuseau, arrondie à l'heure : `2027-03-02T10:00:00`. */
export type IsoDateTime = string;

/* ------------------------------------------------------------------ */
/* GET /config/ui                                                      */
/* ------------------------------------------------------------------ */

/** Une entrée de nomenclature affichable : libellé français + couleur CSS (`#rrggbb`). */
export interface UiEntry {
  label: string;
  color: string;
}

/** États possibles d'une ligne (clés fournies par le backend). */
export type EtatLigne = 'disponible' | 'consigne' | 'indisponible' | 'special';

/** Statut d'alimentation d'un poste. */
export type StatutPoste = 'alimente' | 'risque_n1' | 'non_alimente';

export type StatutSecours = 'total' | 'partiel' | 'nul';

export type NiveauAlerte = 'critique' | 'majeur' | 'info';

export interface UiConfig {
  states: Record<EtatLigne, UiEntry>;
  poste_status: Record<StatutPoste, UiEntry>;
  secours_status: Record<StatutSecours, UiEntry>;
  alert_levels: Record<NiveauAlerte, UiEntry>;
  /** Seuils numériques nommés (ex. `transit_fort_mw`). */
  thresholds: Record<string, number>;
}

/* ------------------------------------------------------------------ */
/* GET /network                                                        */
/* ------------------------------------------------------------------ */

export interface PosteProperties {
  kind: 'poste';
  id: string;
  is_source: boolean;
  /** Vrai si les coordonnées sont approximatives. */
  coord_approx: boolean;
  has_conso: boolean;
}

export interface LigneProperties {
  kind: 'ligne';
  /** Nom complet, suffixe de circuit inclus : `Poste11-Poste21_A`. */
  id: string;
  poste_a: string;
  poste_b: string;
  circuit: 'A' | 'B' | null;
  /** Paire de postes triée sans suffixe : `Poste11-Poste21`. */
  liaison: string;
  tension_kv: number;
  /** Décalage visuel des circuits parallèles : 0 si seul, sinon -1 / +1 (ou plus). */
  offset_index: number;
}

export type PosteFeature = Feature<Point, PosteProperties>;
export type LigneFeature = Feature<LineString, LigneProperties>;
export type NetworkGeoJson = FeatureCollection<
  Point | LineString,
  PosteProperties | LigneProperties
>;

/* ------------------------------------------------------------------ */
/* Élément consignable, réutilisé par toutes les routes de simulation  */
/* ------------------------------------------------------------------ */

export type ElementType = 'ligne' | 'disjoncteur_ligne' | 'jeu_de_barres' | 'disjoncteur_transfo';

/** Pour `ligne` et `disjoncteur_ligne`, `id` est une ligne ; sinon c'est un poste. */
export interface Element {
  type: ElementType;
  id: string;
}

/* ------------------------------------------------------------------ */
/* GET /timeline/range                                                 */
/* ------------------------------------------------------------------ */

export interface TimelineSpan {
  debut: IsoDateTime;
  fin: IsoDateTime;
  /** Durée ISO 8601, ex. `PT1H`. */
  pas: string;
}

export interface TimelineRange {
  histo: TimelineSpan;
  prev: TimelineSpan;
}

/* ------------------------------------------------------------------ */
/* Erreurs                                                             */
/* ------------------------------------------------------------------ */

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}
