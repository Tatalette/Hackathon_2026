import { useUiStore } from '../store/uiStore';
import { useCourant } from './store';

const NB = ' ';

const pluriel = (n: number, mot: string) => `${n}${NB}${mot}${n > 1 ? 's' : ''}`;

/**
 * Widget en haut de la carte, affiché tant qu'une réponse du chat agit sur la carte : rappelle
 * ce qui est montré et permet d'effacer le filtre (tout le réseau, couleur par état, vue de
 * départ). Reste visible quand le panneau du chat est fermé.
 */
export function FiltreChat() {
  const reponse = useCourant((s) => s.echanges.find((e) => e.id === s.actif)?.reponse ?? null);
  const revenirEtat = useCourant((s) => s.revenirEtat);
  const filtre = useUiStore((s) => s.filtre);
  if (!reponse) return null;

  return (
    <div className="filtre-chat" role="status">
      <span className="filtre-chat__point" aria-hidden="true" />
      <span className="filtre-chat__texte">
        <span className="filtre-chat__etiquette">{filtre ? 'Filtre du chat' : 'Vue du chat'}</span>
        <strong>{reponse.titre}</strong>
        {filtre && (
          <span className="filtre-chat__compte">
            {pluriel(filtre.lignes.length, 'ligne')} affichée{filtre.lignes.length > 1 ? 's' : ''}
          </span>
        )}
      </span>
      <button type="button" className="filtre-chat__effacer" onClick={revenirEtat}>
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
  );
}
