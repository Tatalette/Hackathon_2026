import type { ReactNode } from 'react';
import type { UiConfig } from '../types/api';
import { useMenu } from './timeline/useMenu';
import { LegendContenu } from './Legend';

interface AideCarteProps {
  config: UiConfig | undefined;
  /** Bouton affiché juste sous le « ? » (ex. filtre du chat en simulation). */
  extra?: ReactNode;
}

/** Raccourcis du mode simulation, dans l'ordre où on s'en sert. */
const RACCOURCIS: [touches: string[], action: string][] = [
  [['P'], 'Placer un poste : il suit la souris, un clic le pose'],
  [['L'], 'Relier deux postes : un clic sur chacun'],
  [['M'], 'Déplacer le poste ou le groupe sélectionné'],
  [['G'], 'Placer un groupe électrogène : il suit la souris, un clic le pose'],
  [['Maj', 'G'], 'Générer les groupes de secours'],
  [['⌫'], 'Supprimer la sélection (ou Suppr)'],
  [['Ctrl', 'Z'], 'Annuler'],
  [['Ctrl', 'Y'], 'Rétablir'],
  [['Échap'], 'Fermer le menu, annuler l’action en cours'],
];

const SOURIS: [geste: string, action: string][] = [
  ['Survol', 'Nom et état d’une ligne ou d’un poste ; en simulation, coût estimé d’une ligne'],
  ['Clic', 'Sélectionner une ligne (en simulation : aussi un poste ou un groupe)'],
  ['Clic droit', 'Sur une ligne : la consigner ; en simulation : ajouter, modifier ou supprimer'],
  ['Glisser un poste', 'Simulation : le déplacer'],
  ['Clic droit + glisser', 'En 3D : faire pivoter la carte'],
];

/**
 * Bouton « ? » sous la navigation de la carte (+ / − / boussole) : légende, raccourcis clavier
 * de la simulation et gestes de la souris. Se referme au clic en dehors ou sur Échap.
 */
export function AideCarte({ config, extra }: AideCarteProps) {
  const { open, setOpen, ref } = useMenu();
  return (
    <div className="aide-carte" ref={ref}>
      <button
        type="button"
        className="aide-carte__bouton"
        aria-expanded={open}
        aria-label="Aide : légende et raccourcis"
        title="Légende et raccourcis"
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      {extra}
      {open && (
        <div className="aide-carte__panneau" role="dialog" aria-label="Aide de la carte">
          {config && (
            <section className="aide-carte__section">
              <h2>Légende</h2>
              <div className="aide-carte__legende">
                <LegendContenu config={config} />
              </div>
            </section>
          )}
          <section className="aide-carte__section">
            <h2>Raccourcis du mode simulation</h2>
            <dl className="aide-carte__liste">
              {RACCOURCIS.map(([touches, action]) => (
                <div key={action}>
                  <dt>
                    {touches.map((t, i) => (
                      <span key={t}>
                        {i > 0 && '+'}
                        <kbd>{t}</kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="aide-carte__section">
            <h2>Souris</h2>
            <dl className="aide-carte__liste">
              {SOURIS.map(([geste, action]) => (
                <div key={geste}>
                  <dt>{geste}</dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}
