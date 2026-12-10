import { type ReactNode, useId } from 'react';
import { useUiStore } from '../store/uiStore';

interface RepliableProps {
  /** Identifiant retenu d'une visite à l'autre (état déplié / replié). */
  id: string;
  titre: ReactNode;
  /** Information courte affichée à droite du titre, même replié (ex. date de l'état). */
  extra?: ReactNode;
  /** Déplié à la première visite. */
  ouvertParDefaut?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Widget de la colonne de gauche réduit à son titre : la flèche déplie le contenu.
 * Le contenu reste monté quand il est replié (attribut `hidden`), pour garder son état.
 */
export function Repliable({
  id,
  titre,
  extra,
  ouvertParDefaut = false,
  className,
  children,
}: RepliableProps) {
  const ouvert = useUiStore((s) => s.panneauxOuverts[id] ?? ouvertParDefaut);
  const setOuvert = useUiStore((s) => s.setPanneauOuvert);
  const contenuId = useId();

  return (
    <section
      className={`panel repliable${ouvert ? ' is-ouvert' : ''}${className ? ` ${className}` : ''}`}
    >
      <h2 className="panel__title repliable__titre">
        <button
          type="button"
          className="repliable__bouton"
          aria-expanded={ouvert}
          aria-controls={contenuId}
          onClick={() => setOuvert(id, !ouvert)}
        >
          <span className="repliable__libelle">{titre}</span>
          {extra !== undefined && <span className="repliable__extra">{extra}</span>}
          <span className="repliable__chevron" aria-hidden="true" />
        </button>
      </h2>
      <div id={contenuId} className="repliable__contenu" hidden={!ouvert}>
        {children}
      </div>
    </section>
  );
}
