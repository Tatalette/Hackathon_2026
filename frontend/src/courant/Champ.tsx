import { type FormEvent, type KeyboardEvent, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useVoix, voixDisponible } from './useVoix';

interface ChampProps {
  onEnvoyer: (question: string) => void;
  desactive?: boolean;
  placeholder?: string;
}

const HAUTEUR_MAX_PX = 140;
const A_MICRO = voixDisponible();

/** Zone de saisie : Entrée envoie, Maj + Entrée passe la ligne ; micro pour dicter. */
export function Champ({ onEnvoyer, desactive = false, placeholder }: ChampProps) {
  const [texte, setTexte] = useState('');
  const zone = useRef<HTMLTextAreaElement>(null);

  const onVocal = useCallback((t: string) => {
    setTexte((prev) => {
      const nouveau = prev ? `${prev} ${t}` : t;
      return nouveau;
    });
  }, []);

  const { enEcoute, interimaire, erreur, demarrer, arreter } = useVoix(onVocal);

  useLayoutEffect(() => {
    const el = zone.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, HAUTEUR_MAX_PX)}px`;
  }, [texte]);

  const envoyer = (e?: FormEvent) => {
    e?.preventDefault();
    if (desactive || !texte.trim()) return;
    if (enEcoute) arreter();
    onEnvoyer(texte);
    setTexte('');
  };

  const touche = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) envoyer(e);
  };

  const toggleMicro = () => {
    if (enEcoute) arreter();
    else demarrer();
  };

  const affiche = interimaire ? `${texte} ${interimaire}`.trim() : texte;

  return (
    <form className={`courant-champ${enEcoute ? ' courant-champ--ecoute' : ''}`} onSubmit={envoyer}>
      <label htmlFor="courant-question" className="sr-only">
        Votre question sur la carte
      </label>
      <textarea
        id="courant-question"
        ref={zone}
        rows={1}
        value={affiche}
        placeholder={
          enEcoute
            ? 'Parlez maintenant...'
            : (placeholder ?? 'Posez une question sur la carte...')
        }
        onChange={(e) => setTexte(e.target.value)}
        onKeyDown={touche}
        disabled={desactive}
      />
      {A_MICRO && (
        <button
          type="button"
          className={`courant-champ__micro${enEcoute ? ' courant-champ__micro--actif' : ''}`}
          aria-label={enEcoute ? 'Couper le micro' : 'Dicter'}
          onClick={toggleMicro}
          disabled={desactive}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            {enEcoute ? (
              <>
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              </>
            ) : (
              <>
                <path
                  d="M12 1a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M19 10v1a7 7 0 0 1-14 0v-1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="12" y1="19" x2="12" y2="23"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </>
            )}
          </svg>
        </button>
      )}
      <button
        type="submit"
        className="courant-champ__envoyer"
        aria-label="Envoyer la question"
        disabled={desactive || !texte.trim()}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M12 19V5M5 12l7-7 7 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {erreur && <p className="courant-champ__erreur">{erreur}</p>}
    </form>
  );
}
