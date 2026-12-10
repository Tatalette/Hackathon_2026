import { type FormEvent, type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react';

interface ChampProps {
  onEnvoyer: (question: string) => void;
  desactive?: boolean;
  placeholder?: string;
}

const HAUTEUR_MAX_PX = 140;

/** Zone de saisie : Entrée envoie, Maj + Entrée passe à la ligne ; hauteur ajustée au texte. */
export function Champ({ onEnvoyer, desactive = false, placeholder }: ChampProps) {
  const [texte, setTexte] = useState('');
  const zone = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = zone.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, HAUTEUR_MAX_PX)}px`;
  }, [texte]);

  const envoyer = (e?: FormEvent) => {
    e?.preventDefault();
    if (desactive || !texte.trim()) return;
    onEnvoyer(texte);
    setTexte('');
  };

  const touche = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) envoyer(e);
  };

  return (
    <form className="courant-champ" onSubmit={envoyer}>
      <label htmlFor="courant-question" className="sr-only">
        Votre question sur la carte
      </label>
      <textarea
        id="courant-question"
        ref={zone}
        rows={1}
        value={texte}
        placeholder={placeholder ?? 'Posez une question sur la carte…'}
        onChange={(e) => setTexte(e.target.value)}
        onKeyDown={touche}
        disabled={desactive}
      />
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
    </form>
  );
}
