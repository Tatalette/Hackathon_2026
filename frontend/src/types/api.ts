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
export type EtatLigne = 'disponible' | 'consigne' | 'indisponible' | 'special' | 'fictif';

/** Statut d'alimentation d'un poste. */
export type StatutPoste = 'alimente' | 'risque_n1' | 'non_alimente';

export type StatutSecours = 'total' | 'partiel' | 'nul' | 'inconnu';

export type NiveauAlerte = 'critique' | 'majeur' | 'info';

export interface UiConfig {
  states: Record<EtatLigne, UiEntry>;
  poste_status: Record<StatutPoste, UiEntry>;
  secours_status: Record<StatutSecours, UiEntry>;
  alert_levels: Record<NiveauAlerte, UiEntry>;
  /** Seuils numériques nommés (ex. `transit_fort_mw`). */
  thresholds: Record<string, number>;
  meteo: MeteoUiConfig;
}

export type PhenomeneMeteo = 'vent_violent' | 'orage';

export interface MeteoUiConfig {
  phenomenes: Record<PhenomeneMeteo, UiEntry>;
  seuils: {
    rafales_kmh: { vigilance: number; critique: number };
    codes_orage: number[];
    codes_orage_critique: number[];
    cape_orage_jkg: number;
    pluie_orage_mm: number;
  };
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
/* GET /network/state?datetime=                                        */
/* ------------------------------------------------------------------ */

/** Série de données d'où provient l'état : historique (2025) ou prévision (2027). */
export type SourceSerie = 'histo' | 'prev';

/**
 * D'où vient l'état d'une ligne : la série horaire, un événement planifié, une consignation
 * enregistrée à la main ou une consignation fictive (simulation).
 */
/** `surcharge` : ligne déclenchée par une surcharge critique (POST /network/charges). */
export type OrigineEtat = 'serie' | 'evenement' | 'manuel' | 'fictif' | 'surcharge';

export interface Contrainte {
  numero: number;
  texte: string;
}

export interface LigneState {
  id: string;
  etat: EtatLigne;
  origine: OrigineEtat;
  /** Transit en MW, `null` si inconnu (prévision) ou ligne hors service. */
  transit_mw: number | null;
  contraintes: Contrainte[];
  /** Charge recalculée (flux DC), ajoutée par le front depuis POST /network/charges. */
  charge?: ChargeLigne;
}

export interface PosteState {
  id: string;
  alimente: boolean;
  /** Alimenté, alimenté mais coupé à la prochaine perte (`risque_n1`), ou non alimenté. */
  statut: StatutPoste;
}

export interface NetworkState {
  datetime: IsoDateTime;
  source: SourceSerie;
  lignes: LigneState[];
  postes: PosteState[];
  /** Seuils du dégradé de charge, présents quand les charges sont connues. */
  seuils_charge?: SeuilsCharge;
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

/* ------------------------------------------------------------------ */
/* GET /meteo/grille?source=&variables=                                */
/* ------------------------------------------------------------------ */

export type SourceMeteo = 'prevision' | 'scenario';

/** GET /meteo/trajectoires : déplacement des orages et vents violents (seules les heures servent ici). */
export interface TrajectoiresMeteo {
  type: 'FeatureCollection';
  features: { properties: { phenomene: string; debut: IsoDateTime; fin: IsoDateTime } }[];
}

/** Grille météo horaire : `valeurs[variable][instant][indice lat][indice lon]`. */
/* ------------------------------------------------------------------ */
/* HTA (moyenne tension) et groupes électrogènes                       */
/* ------------------------------------------------------------------ */

export interface LigneHtaProperties {
  id: string;
  depart_id: string;
  aerien: number;
  longueur_km: number;
  commune_nom: string | null;
}

export type LigneHtaFeature = Feature<LineString, LigneHtaProperties>;
export type HtaGeoJson = FeatureCollection<LineString, LigneHtaProperties>;

export interface GroupeElectrogene {
  id: string;
  poste_htb_id: string;
  nom: string;
  puissance_kw: number;
  type_carburant: 'diesel' | 'gaz' | 'fioul';
  autonomie_h: number;
  mobile: number;
  etat: 'disponible' | 'en_marche' | 'maintenance' | 'hors_service';
  lat: number | null;
  lon: number | null;
}

/* ------------------------------------------------------------------ */
/* GET /meteo/grille?source=&variables=                                */
/* ------------------------------------------------------------------ */

export interface MeteoGrille {
  source: string;
  modele: string;
  genere_le: string;
  /** Instants ISO 8601 (fuseau éventuel inclus). */
  instants: string[];
  lats: number[];
  lons: number[];
  unites: Record<string, string>;
  valeurs: Record<string, number[][][]>;
}

/** `GET /meteo/plage` : période couverte par la météo enregistrée (m-3 → j+5). */
export interface MeteoPlage {
  debut: string | null;
  fin: string | null;
  maintenant: string;
  modele: string;
  mis_a_jour_le: string | null;
}

/** Fenêtre de la grille demandée au backend (heures locales ISO, bornes incluses). */
export interface FenetreMeteo {
  debut: string;
  fin: string;
}

/* ------------------------------------------------------------------ */
/* GET / PUT /simulation/reseau : réseau du mode simulation            */
/* ------------------------------------------------------------------ */

export interface SimReseauApi {
  postes: { id: string; name: string; lon: number; lat: number; is_source: boolean }[];
  lignes: {
    id: string;
    poste_a: string;
    poste_b: string;
    hors_service: boolean | null;
    origine: LigneProperties | null;
  }[];
  /** Groupes électrogènes du réseau simulé (réels copiés et fictifs). */
  groupes: GroupeElectrogene[];
  /** Date du dernier enregistrement (réponse du GET seulement). */
  enregistre_le?: IsoDateTime;
}

/* ------------------------------------------------------------------ */
/* POST /simulation/cout-lignes                                        */
/* ------------------------------------------------------------------ */

export interface LigneCoutIn {
  id: string;
  poste_a: { lat: number; lon: number };
  poste_b: { lat: number; lon: number };
}

/** Coût de construction estimé d'une ligne HTB (hypothèses du backend, `config.yaml`). */
export interface CoutLigne {
  id: string;
  longueur_km: number;
  cout_aerien_eur: number;
  cout_souterrain_eur: number;
  cellules_eur: number;
}

export interface CoutLignesReponse {
  hypotheses: {
    sinuosite: number;
    aerien_eur_km: number;
    souterrain_eur_km: number;
    cellule_eur: number;
  };
  lignes: CoutLigne[];
}

/* ------------------------------------------------------------------ */
/* POST /compare/export : comparaison de deux états (ODS ou CSV)       */
/* ------------------------------------------------------------------ */

export type PeriodeComparaison = 'jour' | 'semaine' | 'mois';
export type FormatComparaison = 'ods' | 'csv';

export interface EtatComparaisonExport {
  nom: string;
  date: IsoDateTime;
  simulation?: boolean;
  /** Réseau simulé de l'interface (absent : celui enregistré, à défaut le réseau réel). */
  reseau?: ChargesRequete['reseau'];
}

export interface ComparaisonExport {
  /** `simulation` : réseau simulé (mode simulation) au lieu du réseau réel. */
  etats: [EtatComparaisonExport, EtatComparaisonExport];
  periode: PeriodeComparaison;
  format: FormatComparaison;
}

/** Consignation d'une ligne HTB saisie par l'utilisateur (`/consignations`). */
export interface ConsignationSaisie {
  id: number;
  ligne_id: string;
  debut: IsoDateTime;
  fin: IsoDateTime;
  motif: string;
  cree_le: string;
}

export interface ConsignationIn {
  ligne_id: string;
  debut: IsoDateTime;
  fin: IsoDateTime;
  motif?: string;
}

/* ------------------------------------------------------------------ */
/* POST /network/charges : charge des lignes et cascade de surcharges   */
/* ------------------------------------------------------------------ */

export interface ChargeLigne {
  id: string;
  /** Transit recalculé (0 pour une ligne déclenchée). */
  transit_mw: number;
  capacite_mw: number;
  /** Transit / capacité (charge au moment du déclenchement pour une ligne déclenchée). */
  taux: number;
  declenchee: boolean;
}

export interface SeuilsCharge {
  /** Charge sous laquelle la ligne reste jaune. */
  degrade_debut: number;
  /** Charge critique : rouge, la ligne déclenche. */
  critique: number;
}

export interface ChargesLignes {
  datetime: IsoDateTime;
  seuils: SeuilsCharge;
  lignes: ChargeLigne[];
  /** Lignes déclenchées, dans l'ordre de la cascade. */
  declenchements: string[];
  /** Postes alimentés avant la cascade, coupés par les déclenchements. */
  postes_coupes: string[];
}

export interface ChargesRequete {
  datetime: IsoDateTime;
  /** Réseau du mode simulation ; absent : réseau réel. */
  reseau?: {
    postes: { id: string; is_source: boolean }[];
    lignes: { id: string; poste_a: string; poste_b: string; hors_service: boolean | null }[];
  };
}
