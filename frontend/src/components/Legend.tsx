import type { UiConfig, UiEntry } from '../types/api';

interface LegendProps {
  config: UiConfig;
}

/** Légende permanente ; libellés et couleurs viennent exclusivement de `GET /config/ui`. */
export function Legend({ config }: LegendProps) {
  return (
    <section className="panel" aria-label="Légende">
      <h2 className="panel__title">Légende</h2>
      <LegendGroup title="Lignes" entries={config.states} shape="line" />
      <LegendGroup title="Postes" entries={config.poste_status} shape="dot" />
    </section>
  );
}

interface LegendGroupProps {
  title: string;
  entries: Record<string, UiEntry>;
  shape: 'line' | 'dot';
}

function LegendGroup({ title, entries, shape }: LegendGroupProps) {
  return (
    <div className="legend__group">
      <h3>{title}</h3>
      <ul>
        {Object.entries(entries).map(([key, { label, color }]) => (
          <li key={key}>
            <span
              className={`legend__swatch legend__swatch--${shape}`}
              style={{ background: color }}
            />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
