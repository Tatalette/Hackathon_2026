import { useEffect } from 'react';
import { useUiStore } from '../store/uiStore';
import { DALTONISMES } from '../utils/daltonisme';
import { useMenu } from './timeline/useMenu';

/**
 * Bouton de l'en-tête pour le mode daltonien : la liste des types de daltonisme, et la palette
 * de la carte, de la légende et des infobulles suit le choix (retenu d'une visite à l'autre).
 */
export function ChoixDaltonisme() {
  const mode = useUiStore((s) => s.daltonisme);
  const setMode = useUiStore((s) => s.setDaltonisme);
  const { open, setOpen, ref } = useMenu();

  // Couleurs fixées en CSS (jours consignés du calendrier…) : suivent `data-daltonisme`.
  useEffect(() => {
    if (mode === 'aucun') delete document.documentElement.dataset.daltonisme;
    else document.documentElement.dataset.daltonisme = mode;
  }, [mode]);

  const actif = mode !== 'aucun';
  return (
    <div className="daltonisme" ref={ref}>
      <button
        type="button"
        className="oeil"
        aria-haspopup="true"
        aria-expanded={open}
        aria-pressed={actif}
        aria-label="Mode daltonien"
        title={
          actif
            ? `Mode daltonien : ${DALTONISMES.find((d) => d.id === mode)?.label}`
            : 'Mode daltonien'
        }
        onClick={() => setOpen((o) => !o)}
      >
        <Palette />
      </button>
      {open && (
        <div className="daltonisme__menu" role="radiogroup" aria-label="Vision des couleurs">
          <p className="daltonisme__titre">Vision des couleurs</p>
          {DALTONISMES.map((d) => (
            <button
              key={d.id}
              type="button"
              role="radio"
              aria-checked={mode === d.id}
              className="daltonisme__option"
              onClick={() => {
                setMode(d.id);
                setOpen(false);
              }}
            >
              <span className="daltonisme__libelle">{d.label}</span>
              <small>{d.detail}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Palette() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5C21 6.6 17 3 12 3Z" />
      <circle cx="7.5" cy="11" r="1" fill="currentColor" />
      <circle cx="10" cy="7" r="1" fill="currentColor" />
      <circle cx="14.5" cy="7" r="1" fill="currentColor" />
    </svg>
  );
}
