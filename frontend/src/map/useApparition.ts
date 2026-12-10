import { useEffect, useState } from 'react';

const moinsDeMouvement = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/**
 * Horloge de l'apparition du réseau : temps écoulé (ms) depuis le dernier changement de `cle`,
 * image par image, puis `null` une fois `fin` dépassée (réseau complet). `cle` nulle : rien à
 * animer. Sans animation si l'utilisateur a demandé moins de mouvement.
 */
export function useApparition(cle: string | null, fin: number): number | null {
  // Temps écoulé, avec la clé à laquelle il se rapporte.
  const [etat, setEtat] = useState<{ cle: string | null; t: number | null }>({
    cle: null,
    t: null,
  });

  const anime = cle !== null && !moinsDeMouvement();

  useEffect(() => {
    if (!anime) return;
    let image = 0;
    const depart = performance.now();
    // Les mises à jour se font image par image, jamais directement dans l'effet.
    const avancer = (maintenant: number) => {
      const t = Math.max(0, maintenant - depart);
      setEtat({ cle, t: t >= fin ? null : t });
      if (t < fin) image = requestAnimationFrame(avancer);
    };
    image = requestAnimationFrame(avancer);
    return () => cancelAnimationFrame(image);
  }, [anime, cle, fin]);

  if (!anime) return null;
  // Clé qui vient de changer, première image pas encore passée : l'animation part de zéro
  // (sans cela, le réseau complet s'afficherait une image avant de disparaître).
  return etat.cle === cle ? etat.t : 0;
}
