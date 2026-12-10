import { useEffect, useRef, useState } from 'react';

/**
 * Renvoie `value` au plus une fois toutes les `intervalMs` millisecondes, la dernière valeur
 * étant toujours transmise. Sert à ne pas interroger le backend à chaque pixel quand on fait
 * glisser la timeline, tout en gardant une carte qui suit le geste.
 */
export function useThrottledValue<T>(value: T, intervalMs: number): T {
  const [throttled, setThrottled] = useState(value);
  const lastEmit = useRef(0);

  useEffect(() => {
    const wait = Math.max(0, lastEmit.current + intervalMs - Date.now());
    const id = setTimeout(() => {
      lastEmit.current = Date.now();
      setThrottled(value);
    }, wait);
    return () => clearTimeout(id);
  }, [value, intervalMs]);

  return throttled;
}
