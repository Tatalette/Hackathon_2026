/**
 * Registre des fonds de carte proposés à l'utilisateur.
 * Ajouter un fond = écrire son `buildXxxStyle()` et l'ajouter à `BASEMAPS`.
 */
import type { StyleSpecification } from 'maplibre-gl';
import { buildNaturelStyle } from './naturelStyle';
import { buildOfflineStyle } from './offlineStyle';
import { buildTechniqueStyle } from './techniqueStyle';

export type BaseMapId = 'technique' | 'naturel';

export interface BaseMapDefinition {
  id: BaseMapId;
  label: string;
  /** Thème des libellés posés sur la carte : clair sur fond sombre, ou l'inverse. */
  tone: 'dark' | 'light';
  build: () => StyleSpecification;
}

export const BASEMAPS: Record<BaseMapId, BaseMapDefinition> = {
  technique: { id: 'technique', label: 'Plan technique', tone: 'dark', build: buildTechniqueStyle },
  naturel: { id: 'naturel', label: 'Satellite naturel', tone: 'light', build: buildNaturelStyle },
};

export const DEFAULT_BASEMAP: BaseMapId = 'technique';

/** Style effectivement appliqué : le fond choisi, ou le repli hors ligne si le MNT est injoignable. */
export function styleFor(id: BaseMapId, offline: boolean): StyleSpecification {
  return offline ? buildOfflineStyle() : BASEMAPS[id].build();
}

export { isDemReachable, TERRAIN_SOURCE_ID } from './demSource';
