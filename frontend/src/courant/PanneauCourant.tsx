import { useEffect, useMemo, useRef } from 'react';
import { useUiStore } from '../store/uiStore';
import type { LigneFeature } from '../types/api';
import { boundsOf } from '../utils/geo';
import { Champ } from './Champ';
import type { ContexteCarte, ReponseCourant } from './moteur';
import { type Echange, moinsDeMouvement, useCourant } from './store';
import './courant.css';

const NB = ' ';
const SUGGESTIONS = [
  'Montre-moi le réseau haute tension',
  'Le vent de demain sur les lignes',
  `Des lignes hors service${NB}?`,
  'Les lignes autour d’Ajaccio',
];

interface PanneauCourantProps {
  /** Données de la carte ; `null` tant que le réseau n'est pas chargé. */
  contexte: ContexteCarte | null;
}

/**
 * Panneau de conversation à droite de la carte. Courant répond en texte et agit sur la carte
 * principale : couleur des lignes (état, tension, vent), lignes mises en avant, cadrage.
 */
export function PanneauCourant({ contexte }: PanneauCourantProps) {
  const echanges = useCourant((s) => s.echanges);
  const actif = useCourant((s) => s.actif);
  const envoyer = useCourant((s) => s.envoyer);
  const arreter = useCourant((s) => s.arreter);
  const revenirEtat = useCourant((s) => s.revenirEtat);
  const effacer = useCourant((s) => s.effacer);
  const setCourantOpen = useUiStore((s) => s.setCourantOpen);
  const fil = useRef<HTMLDivElement>(null);

  const enCours = echanges.some((e) => e.statut === 'en-cours');
  const reponseActive = echanges.find((e) => e.id === actif)?.reponse ?? null;
  const lignesParId = useMemo(
    () => new Map(contexte?.lignes.map((l) => [l.properties.id, l])),
    [contexte],
  );
  const poser = (question: string) => {
    if (contexte) envoyer(question, contexte);
  };

  // Le fil défile jusqu'au dernier échange quand il change.
  const dernier = echanges[echanges.length - 1];
  useEffect(() => {
    const el = fil.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: moinsDeMouvement() ? 'auto' : 'smooth' });
  }, [echanges.length, dernier?.statut]);

  return (
    <aside className="courant" aria-labelledby="courant-titre">
      <header className="courant__entete">
        <div>
          <h2 id="courant-titre">Courant</h2>
          <p>Posez une question, la carte répond.</p>
        </div>
        <div className="courant__outils">
          {echanges.length > 0 && (
            <button type="button" className="courant-bouton-texte" onClick={effacer}>
              Effacer
            </button>
          )}
          <button
            type="button"
            className="courant-icone"
            aria-label="Fermer le panneau Courant"
            onClick={() => setCourantOpen(false)}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      {reponseActive && (
        <div className="courant__bandeau" role="status">
          <span>
            Sur la carte{NB}: <strong>{reponseActive.titre}</strong>
          </span>
          <button type="button" className="courant-bouton-texte" onClick={revenirEtat}>
            Revenir à l’état du réseau
          </button>
        </div>
      )}

      <div
        className="courant__fil"
        ref={fil}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {echanges.length === 0 ? (
          <div className="courant__accueil">
            <h3>Que voulez-vous voir sur la carte{NB}?</h3>
            <ul>
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    className="courant-pastille"
                    onClick={() => poser(s)}
                    disabled={!contexte}
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          echanges.map((e) => (
            <EchangeVue
              key={e.id}
              echange={e}
              actif={e.id === actif}
              lignesParId={lignesParId}
              onRelance={poser}
              desactive={enCours || !contexte}
            />
          ))
        )}
      </div>

      <footer className="courant__pied">
        {enCours ? (
          <div className="courant__attente">
            <span className="courant-pulsation" aria-hidden="true" />
            <span>Courant met à jour la carte…</span>
            <button type="button" className="courant-bouton-texte" onClick={arreter}>
              Arrêter
            </button>
          </div>
        ) : (
          <Champ
            onEnvoyer={poser}
            desactive={!contexte}
            placeholder={contexte ? undefined : 'Chargement du réseau…'}
          />
        )}
      </footer>
    </aside>
  );
}

interface EchangeVueProps {
  echange: Echange;
  actif: boolean;
  lignesParId: Map<string, LigneFeature>;
  onRelance: (question: string) => void;
  desactive: boolean;
}

function EchangeVue({ echange, actif, lignesParId, onRelance, desactive }: EchangeVueProps) {
  const afficher = useCourant((s) => s.afficher);
  return (
    <div className="courant-echange">
      <p className="courant-bulle">{echange.question}</p>
      {echange.statut === 'en-cours' && (
        <p className="courant-note">Courant cherche dans les données…</p>
      )}
      {echange.statut === 'arrete' && <p className="courant-note">Arrêté.</p>}
      {echange.statut === 'erreur' && (
        <p className="courant-note courant-note--erreur">
          La réponse a échoué.{' '}
          <button
            type="button"
            className="courant-bouton-texte"
            onClick={() => onRelance(echange.question)}
            disabled={desactive}
          >
            Réessayer
          </button>
        </p>
      )}
      {echange.reponse && (
        <ReponseVue
          reponse={echange.reponse}
          actif={actif}
          onAfficher={() => afficher(echange.id)}
          lignesParId={lignesParId}
          onRelance={onRelance}
          desactive={desactive}
        />
      )}
    </div>
  );
}

interface ReponseVueProps {
  reponse: ReponseCourant;
  actif: boolean;
  onAfficher: () => void;
  lignesParId: Map<string, LigneFeature>;
  onRelance: (question: string) => void;
  desactive: boolean;
}

function ReponseVue({
  reponse,
  actif,
  onAfficher,
  lignesParId,
  onRelance,
  desactive,
}: ReponseVueProps) {
  const selectLigne = useUiStore((s) => s.selectLigne);
  const hoverLigne = useUiStore((s) => s.hoverLigne);
  const focusOn = useUiStore((s) => s.focusOn);
  const selected = useUiStore((s) => s.selectedLigne);

  const montrerLigne = (id: string) => {
    selectLigne(id);
    const ligne = lignesParId.get(id);
    if (ligne) focusOn(boundsOf(ligne.geometry.coordinates));
  };

  return (
    <article className={actif ? 'courant-reponse courant-reponse--active' : 'courant-reponse'}>
      <h3>{reponse.titre}</h3>
      <p className="courant-reponse__texte">{reponse.reponse}</p>

      {reponse.liste && (
        <div className="courant-liste">
          <h4>{reponse.liste.titre}</h4>
          <ul>
            {reponse.liste.elements.map((el) => (
              <li key={el.id}>
                <button
                  type="button"
                  aria-pressed={selected === el.id}
                  onClick={() => montrerLigne(el.id)}
                  onMouseEnter={() => hoverLigne(el.id)}
                  onMouseLeave={() => hoverLigne(null)}
                  onFocus={() => hoverLigne(el.id)}
                  onBlur={() => hoverLigne(null)}
                >
                  <span>{el.libelle}</span>
                  <b>{el.valeur}</b>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {reponse.carte &&
        (actif ? (
          <p className="courant-reponse__statut">Affiché sur la carte</p>
        ) : (
          <button type="button" className="courant-bouton-texte" onClick={onAfficher}>
            Afficher sur la carte
          </button>
        ))}

      {reponse.relances.length > 0 && (
        <div className="courant-relances">
          <span>Et ensuite{NB}?</span>
          <div>
            {reponse.relances.map((r) => (
              <button
                key={r}
                type="button"
                className="courant-pastille"
                onClick={() => onRelance(r)}
                disabled={desactive}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      )}

      {reponse.source && <p className="courant-source">{reponse.source}</p>}
    </article>
  );
}
