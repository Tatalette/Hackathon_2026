import { useUiStore } from '../store/uiStore';
import { type ClasseCouleur, type ColorMode, classesLignes } from '../map/colorModes';
import type { UiConfig, UiEntry } from '../types/api';
import { Repliable } from './Repliable';

interface LegendProps {
  config: UiConfig;
}

/** Titre du groupe « Lignes » selon la couleur choisie (par l'utilisateur ou par Courant). */
const LIGNES_TITRES: Record<ColorMode, string> = {
  etat: 'Lignes',
  tension: 'Lignes, par tension',
  vent: 'Lignes, rafales prévues demain',
};

/**
 * Légende permanente. Par défaut, libellés et couleurs viennent de `GET /config/ui` ; quand
 * l'assistant Courant colore les lignes par tension ou par vent, la légende des lignes suit.
 */
export function Legend({ config }: LegendProps) {
  return (
    <Repliable id="legende" titre="Légende">
      <LegendContenu config={config} />
    </Repliable>
  );
}

/** Groupes de la légende, sans cadre (repris dans la bulle d'aide « ? » de la carte). */
export function LegendContenu({ config }: LegendProps) {
  const colorMode = useUiStore((s) => s.colorMode);
  return (
    <>
      <div className="legend__group">
        <h3>{LIGNES_TITRES[colorMode]}</h3>
        <LegendList entries={classesLignes(colorMode, config)} shape="line" />
      </div>
      <div className="legend__group">
        <h3>Postes</h3>
        <LegendList entries={Object.values(config.poste_status)} shape="dot" />
      </div>
    </>
  );
}

interface LegendListProps {
  entries: (UiEntry | ClasseCouleur)[];
  shape: 'line' | 'dot';
}

export function LegendList({ entries, shape }: LegendListProps) {
  return (
    <ul>
      {entries.map((entry) => {
        const dashed = 'dashed' in entry && entry.dashed === true;
        return (
          <li key={entry.label}>
            <span
              className={`legend__swatch legend__swatch--${shape}${dashed ? ' legend__swatch--dashed' : ''}`}
              style={dashed ? { color: entry.color } : { background: entry.color }}
            />
            {entry.label}
          </li>
        );
      })}
    </ul>
  );
}
