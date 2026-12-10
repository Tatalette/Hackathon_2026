/**
 * Infobulle de la carte (survol d'une ligne ou d'un poste), à partir de l'état réseau affiché.
 * Libellés et couleurs viennent de `GET /config/ui`, comme partout ailleurs.
 */
import type { PickingInfo } from '@deck.gl/core';
import type {
  GroupeElectrogene,
  LigneFeature,
  LigneHtaFeature,
  NetworkState,
  PosteFeature,
  UiConfig,
} from '../types/api';
import { type StationNames, ligneLabel, stationLabel } from '../utils/placeNames';
import type { InterconnexionFeature } from './layers/interconnexionsLayer';
import { ID_PICTOS } from './layers/pictosLayer';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ORIGINE_LABELS = {
  serie: 'série horaire',
  evenement: 'indisponibilité planifiée',
  manuel: 'consignation enregistrée',
  fictif: 'consignation simulée',
} as const;

export function createTooltip(
  config: UiConfig | undefined,
  state: NetworkState | undefined,
  names: StationNames,
  /** Rafales prévues demain (km/h), affichées quand les lignes sont colorées par le vent. */
  rafales: Map<string, number> | null = null,
) {
  const lignes = new Map(state?.lignes.map((l) => [l.id, l]));
  const postes = new Map(state?.postes.map((p) => [p.id, p]));

  return ({ object, layer }: PickingInfo) => {
    if (!object || !layer || !config) return null;

    if (layer.id === 'lignes' || layer.id === ID_PICTOS) {
      const { id, poste_a, poste_b, circuit } = (object as LigneFeature).properties;
      const ligne = lignes.get(id);
      const etat = config.states[ligne?.etat ?? 'disponible'];
      const details = [
        ligne && ligne.etat !== 'disponible' ? ORIGINE_LABELS[ligne.origine] : null,
        ligne?.transit_mw != null ? `transit ${ligne.transit_mw.toFixed(1)} MW` : null,
        ligne?.contraintes.length ? `${ligne.contraintes.length} contrainte(s)` : null,
      ].filter(Boolean);
      const rafale = rafales?.get(id);
      return wrap(
        `<strong>${escape(ligneLabel(poste_a, poste_b, names))}${circuit ? ` <em>${circuit}</em>` : ''}</strong>` +
          `<span class="map-tooltip__state"><i style="background:${escape(etat.color)}"></i>${escape(etat.label)}</span>` +
          (details.length ? `<small>${escape(details.join(' · '))}</small>` : '') +
          (rafale !== undefined ? `<small>Rafale max prévue demain : ${rafale} km/h</small>` : '') +
          `<small class="map-tooltip__id">${escape(id)}</small>`,
      );
    }

    if (layer.id === 'postes') {
      const { id, is_source } = (object as PosteFeature).properties;
      const status = config.poste_status[postes.get(id)?.statut ?? 'alimente'];
      return wrap(
        `<strong>${escape(stationLabel(id, names))}</strong>` +
          `<span class="map-tooltip__state"><i style="background:${escape(status.color)}"></i>${escape(status.label)}</span>` +
          (is_source ? '<small>poste source (hypothèse)</small>' : '') +
          `<small class="map-tooltip__id">${escape(id)} · nom d'après la commune la plus proche</small>`,
      );
    }
    if (layer.id === 'lignes-hta') {
      const p = (object as LigneHtaFeature).properties;
      return wrap(
        `<strong>Ligne HTA ${escape(p.id)}</strong>` +
          `<small>${p.aerien ? 'aérien' : 'souterrain'} · ${p.longueur_km?.toFixed(1) ?? '?'} km</small>` +
          (p.commune_nom ? `<small>${escape(p.commune_nom)}</small>` : '') +
          `<small class="map-tooltip__id">${escape(p.depart_id)}</small>`,
      );
    }
    if (layer.id === 'groupes-electrogenes') {
      const g = object as GroupeElectrogene;
      const etats: Record<string, string> = {
        disponible: 'Disponible',
        en_marche: 'En marche',
        maintenance: 'Maintenance',
        hors_service: 'Hors service',
      };
      return wrap(
        `<strong>${escape(g.nom)}</strong>` +
          `<small>${g.puissance_kw} kW · ${g.type_carburant} · ${g.autonomie_h}h</small>` +
          `<small>${etats[g.etat] ?? g.etat}${g.mobile ? ' · mobile' : ''}</small>` +
          `<small class="map-tooltip__id">${escape(g.id)}</small>`,
      );
    }
    if (layer.id === 'interconnexions') {
      const { nom, tension_kv, courant, pose } = (object as InterconnexionFeature).properties;
      return wrap(
        `<strong>${escape(nom)}</strong>` +
          `<small>${tension_kv} kV ${courant === 'continu' ? 'continu' : 'alternatif'} · ${pose === 'sous-marin' ? 'câble sous-marin' : 'ligne aérienne'}</small>` +
          '<small class="map-tooltip__id">tracé indicatif, hors données du backend</small>',
      );
    }
    return null;
  };
}

/** deck.gl applique son propre style aux infobulles : on le neutralise au profit du CSS. */
function wrap(html: string) {
  return {
    html: `<div class="map-tooltip">${html}</div>`,
    style: { background: 'transparent', padding: '0', boxShadow: 'none' },
  };
}
