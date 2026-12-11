import { useUiStore } from '../store/uiStore';
import { useMenu } from '../components/timeline/useMenu';
import { useCourant } from './store';

const NB = ' ';

const pluriel = (n: number, mot: string) => `${n}${NB}${mot}${n > 1 ? 's' : ''}`;

/**
 * Filtre du chat en mode simulation : la barre de simulation occupe le haut de la carte, le
 * rappel du filtre (`FiltreChat`) se replie donc en un bouton sous le « ? », qui déroule le
 * titre de la vue, le nombre de lignes affichées et « Effacer le filtre ».
 */
export function FiltreChatMenu() {
  const reponse = useCourant((s) => s.echanges.find((e) => e.id === s.actif)?.reponse ?? null);
  const revenirEtat = useCourant((s) => s.revenirEtat);
  const filtre = useUiStore((s) => s.filtre);
  const { open, setOpen, ref } = useMenu();
  if (!reponse) return null;
  const etiquette = filtre ? 'Filtre du chat' : 'Vue du chat';

  return (
    <div className="filtre-menu" ref={ref}>
      <button
        type="button"
        className="aide-carte__bouton filtre-menu__bouton"
        aria-expanded={open}
        aria-label={`${etiquette} : ${reponse.titre}`}
        title={`${etiquette} : ${reponse.titre}`}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">
          <path
            d="M4 5h16l-6 7.5V19l-4-2v-4.5L4 5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
        <span className="filtre-menu__point" aria-hidden="true" />
      </button>
      {open && (
        <div className="filtre-menu__panneau" role="dialog" aria-label={etiquette}>
          <span className="filtre-chat__etiquette">{etiquette}</span>
          <strong>{reponse.titre}</strong>
          {filtre && (
            <span className="filtre-chat__compte">
              {pluriel(filtre.lignes.length, 'ligne')} affichée
              {filtre.lignes.length > 1 ? 's' : ''}
            </span>
          )}
          <button
            type="button"
            className="filtre-chat__effacer"
            onClick={() => {
              revenirEtat();
              setOpen(false);
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
            Effacer le filtre
          </button>
        </div>
      )}
    </div>
  );
}
