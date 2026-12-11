import { useCallback, useEffect, useRef, useState } from 'react';

type SpeechRecognitionEvent = Event & { results: SpeechRecognitionResultList };
type SpeechRecognitionErrorEvent = Event & { error: string };

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognition(): SpeechRecognitionCtor | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as SpeechRecognitionCtor | null;
}

export function voixDisponible(): boolean {
  return getSpeechRecognition() !== null;
}

export interface EtatVoix {
  enEcoute: boolean;
  interimaire: string;
  erreur: string | null;
  demarrer: () => void;
  arreter: () => void;
}

export function useVoix(onResultat: (texte: string) => void): EtatVoix {
  const [enEcoute, setEnEcoute] = useState(false);
  const [interimaire, setInterimaire] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const onResultatRef = useRef(onResultat);
  onResultatRef.current = onResultat;

  useEffect(() => {
    return () => {
      recRef.current?.abort();
    };
  }, []);

  const demarrer = useCallback(() => {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      setErreur('Reconnaissance vocale non disponible dans ce navigateur.');
      return;
    }

    recRef.current?.abort();

    const rec = new Ctor();
    rec.lang = 'fr-FR';
    rec.continuous = false;
    rec.interimResults = true;
    recRef.current = rec;

    rec.onstart = () => {
      setEnEcoute(true);
      setErreur(null);
      setInterimaire('');
    };

    rec.onresult = (e: SpeechRecognitionEvent) => {
      let final = '';
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          final += r[0].transcript;
        } else {
          interim += r[0].transcript;
        }
      }
      if (final) {
        setInterimaire('');
        onResultatRef.current(final.trim());
      } else {
        setInterimaire(interim);
      }
    };

    rec.onerror = (e: SpeechRecognitionErrorEvent) => {
      if (e.error === 'aborted' || e.error === 'no-speech') return;
      const messages: Record<string, string> = {
        'not-allowed': 'Microphone refusé. Autorisez-le dans les paramètres du navigateur.',
        'network': 'Erreur réseau pour la reconnaissance vocale.',
      };
      setErreur(messages[e.error] ?? `Erreur vocale : ${e.error}`);
    };

    rec.onend = () => {
      setEnEcoute(false);
      setInterimaire('');
      recRef.current = null;
    };

    try {
      rec.start();
    } catch {
      setErreur('Impossible de démarrer la reconnaissance vocale.');
    }
  }, []);

  const arreter = useCallback(() => {
    recRef.current?.stop();
  }, []);

  return { enEcoute, interimaire, erreur, demarrer, arreter };
}
