/**
 * Panneau Météo : affichage sur la carte, source des données, heure consultée (curseur et
 * lecture), résumé de l'heure et légende. La météo a sa propre échelle de temps : les 72 h de
 * prévision Open-Meteo, ou les heures du scénario d'orage fictif.
 */
import { useEffect, useMemo } from 'react';
import { errorMessage } from '../api/errors';
import type { MeteoUiConfig, SourceMeteo } from '../types/api';
import { SEUIL_ORANGE_KMH, SEUIL_ROUGE_KMH } from './danger';
import { cellulesInterpolees, valeur } from './grille';
import { LIBELLES_ICONES, URL_DANGER, URL_ICONES } from './icones';
import { useMeteoStore } from './store';
import { Repliable } from '../components/Repliable';
import { useMeteo } from './useMeteo';
import './meteo.css';

const SOURCES: { id: SourceMeteo; label: string }[] = [
  { id: 'prevision', label: 'Prévision' },
  { id: 'scenario', label: "Scénario d'orage" },
];
/** Lecture continue : une heure de prévision défile en 1,5 s. */
const SECONDES_PAR_HEURE = 1.5;
/** Pendant la lecture, au plus 30 mises à jour par seconde. */
const INTERVALLE_LECTURE_MS = 1000 / 30;
/** Pas du curseur : 6 minutes. */
const PAS_CURSEUR_H = 0.1;
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

function libelleHeure(iso: string, minutes = 0): string {
  const d = new Date(new Date(iso).getTime() + minutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const mn = d.getMinutes() ? pad(d.getMinutes()) : '';
  return `${JOURS[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}h${mn}`;
}

/** Libellé de l'instant `t` (heures depuis le début de la grille, éventuellement fractionnaire). */
function libelleInstant(instants: string[], t: number): string {
  const h = Math.floor(t);
  return libelleHeure(instants[h] ?? '', Math.round((t - h) * 60));
}

interface MeteoPanelProps {
  config: MeteoUiConfig;
  vue3d: boolean;
}

export function MeteoPanel({ config, vue3d }: MeteoPanelProps) {
  const { actif, source, grille, t } = useMeteo();
  const setActif = useMeteoStore((s) => s.setActif);
  const setSource = useMeteoStore((s) => s.setSource);
  const setIndice = useMeteoStore((s) => s.setIndice);
  const lecture = useMeteoStore((s) => s.lecture);
  const setLecture = useMeteoStore((s) => s.setLecture);
  const g = grille.data;
  const n = g?.instants.length ?? 0;

  // Lecture continue, en boucle : l'heure avance au rythme de l'horloge, sans à-coups.
  useEffect(() => {
    if (!lecture || n < 2) return;
    let id = 0;
    let dernier = performance.now();
    const boucle = (maintenant: number) => {
      id = requestAnimationFrame(boucle);
      if (maintenant - dernier < INTERVALLE_LECTURE_MS) return;
      const courant = useMeteoStore.getState().indice ?? 0;
      const suivant = courant + (maintenant - dernier) / 1000 / SECONDES_PAR_HEURE;
      dernier = maintenant;
      setIndice(suivant > n - 1 ? 0 : suivant);
    };
    if (useMeteoStore.getState().indice === null) setIndice(t ?? 0);
    id = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(id);
    // `t` ne sert qu'au démarrage : la boucle lit ensuite l'état elle-même.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lecture, n, setIndice]);

  // Résumé de l'heure : rafale maximale et nombre de cellules d'orage.
  const resume = useMemo(() => {
    if (!g || t === null) return null;
    let rafale = 0;
    g.lats.forEach((_, i) =>
      g.lons.forEach((__, j) => {
        rafale = Math.max(rafale, valeur(g, 'wind_gusts_10m', t, i, j));
      }),
    );
    const orages = cellulesInterpolees(g, t, config.seuils).filter((c) => (c.opacite ?? 1) >= 0.5);
    return { rafale: Math.round(rafale), orages: orages.length };
  }, [g, t, config.seuils]);

  const { vigilance, critique } = config.seuils.rafales_kmh;
  const niveau =
    resume && resume.rafale >= critique
      ? 'critique'
      : resume && resume.rafale >= vigilance
        ? 'vigilance'
        : null;

  return (
    <Repliable id="meteo" titre="Météo" className="meteo">
      <div className="meteo__entete">
        <label className="toggle meteo__interrupteur">
          <input type="checkbox" checked={actif} onChange={(e) => setActif(e.target.checked)} />
          Afficher
        </label>
      </div>

      {actif && (
        <>
          <div className="segmented" role="radiogroup" aria-label="Source des données météo">
            {SOURCES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={source === id}
                className={source === id ? 'segmented__item is-active' : 'segmented__item'}
                onClick={() => setSource(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {grille.isPending && <p className="panel__hint">Chargement de la météo…</p>}
          {grille.error && (
            <p className="panel__hint meteo__erreur">
              Météo indisponible : {errorMessage(grille.error)}
            </p>
          )}

          {g && t !== null && (
            <>
              <div className="meteo__heure">
                <button
                  type="button"
                  className="meteo__bouton"
                  aria-label="Heure précédente"
                  disabled={t <= 0}
                  onClick={() => {
                    setLecture(false);
                    setIndice(Math.ceil(t) - 1);
                  }}
                >
                  ‹
                </button>
                <strong>{libelleInstant(g.instants, t)}</strong>
                <button
                  type="button"
                  className="meteo__bouton"
                  aria-label="Heure suivante"
                  disabled={t >= n - 1}
                  onClick={() => {
                    setLecture(false);
                    setIndice(Math.floor(t) + 1);
                  }}
                >
                  ›
                </button>
                <button
                  type="button"
                  className="meteo__bouton"
                  aria-label={lecture ? 'Pause' : 'Lecture'}
                  onClick={() => setLecture(!lecture)}
                >
                  {lecture ? '❚❚' : '▶'}
                </button>
              </div>
              <input
                type="range"
                className="meteo__curseur"
                min={0}
                max={n - 1}
                step={PAS_CURSEUR_H}
                value={t}
                aria-label="Heure de la prévision"
                onChange={(e) => {
                  setLecture(false);
                  setIndice(Number(e.target.value));
                }}
              />
              <p className="panel__hint meteo__periode">
                {libelleHeure(g.instants[0] ?? '')} → {libelleHeure(g.instants[n - 1] ?? '')}
                {g.source === 'scenario' ? ' · données fictives' : ` · ${g.modele}`}
              </p>

              {resume && (
                <p className={`meteo__resume${niveau ? ` meteo__resume--${niveau}` : ''}`}>
                  Rafales jusqu'à <strong>{resume.rafale} km/h</strong>
                  {resume.orages > 0 &&
                    ` · ${resume.orages} cellule${resume.orages > 1 ? 's' : ''} d'orage`}
                </p>
              )}

              {vue3d ? (
                <p className="panel__hint">
                  Nuages d'orage animés, avec éclairs. Le vent est dessiné par de fines lignes
                  grises animées là où il souffle ; au-delà de {vigilance} km/h, la rafale flotte en
                  blanc au-dessus du sol. Un panneau danger flottant pointe les lignes et postes HTB
                  exposés.
                </p>
              ) : (
                <>
                  <ul className="meteo__icones">
                    {(['orage', 'vent'] as const).map((ic) => (
                      <li key={ic}>
                        <img src={URL_ICONES[ic]} alt="" width={20} height={20} />
                        {LIBELLES_ICONES[ic]}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <ul className="meteo__icones" aria-label="Panneaux danger">
                {(
                  [
                    ['jaune', `de ${vigilance} à ${SEUIL_ORANGE_KMH} km/h`],
                    ['orange', `de ${SEUIL_ORANGE_KMH} à ${SEUIL_ROUGE_KMH} km/h`],
                    ['rouge', `au-delà de ${SEUIL_ROUGE_KMH} km/h`],
                  ] as const
                ).map(([niveau, plage]) => (
                  <li key={niveau} className="meteo__icones-large">
                    <img src={URL_DANGER[niveau]} alt="" width={20} height={18} />
                    Ligne ou poste HTB exposé, rafales {plage}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Repliable>
  );
}
