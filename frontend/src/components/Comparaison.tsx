/**
 * Outil de comparaison, dans l'en-tête à droite du titre : bouton « Comparaison », puis une
 * case numérotée par état (1, 2 au départ) et « + » pour en ajouter un (3, 4, 5…).
 * À partir de 10 états, les cases deviennent un menu déroulant horizontal : une bande de
 * largeur fixe, parcourue avec les flèches ‹ › ou la molette.
 *
 * Chaque état mémorise sa date-heure : la case cliquée devient l'état actif, la timeline passe à
 * sa date, et tant qu'il est actif la date choisie dans la timeline est enregistrée dans cet état
 * seulement. Le bouton « Comparaison » ouvre un menu : export d'images ou d'un tableau ODT / CSV.
 * La poubelle supprime l'état actif, « réinitialiser » revient aux états 1 et 2 (avec
 * confirmation, sauf si « Ne plus me demander aujourd'hui » a été coché ce jour-là).
 *
 * État simulation (case violette, un seul) : l'état actif en entrant en mode simulation. Aller
 * sur sa case entre en simulation ; aller sur une autre case en sort.
 */
import { useEffect, useRef, useState } from 'react';
import { FenetreConfirmation } from '../comparaison/FenetreConfirmation';
import { FenetreExport, type TypeExport } from '../comparaison/FenetreExport';
import {
  libelleDate,
  nomEtat,
  useComparaisonStore,
  type ActionConfirmee,
} from '../comparaison/store';
import { useSimulationStore } from '../simulation/store';
import { useUiStore } from '../store/uiStore';
import './comparaison.css';

/** À partir de ce nombre d'états, les cases défilent dans une bande. */
export const SEUIL_DEROULANT = 10;
/** Cases visibles à la fois dans la bande déroulante. */
const CASES_VISIBLES = 8;
/** Largeur d'une case et écart entre deux cases (px), comme dans comparaison.css. */
const LARGEUR_CASE = 30;
const ECART = 6;

interface ComparaisonProps {
  /** Entrée (ou sortie) du mode simulation ; absent tant que le réseau n'est pas chargé. */
  onSimulation?: () => void;
}

/** Le mode simulation suit l'état choisi : actif sur l'état simulation, coupé sur les autres. */
function synchroniserSimulation(numero: number | null, onSimulation?: () => void) {
  const sim = useSimulationStore.getState();
  const surSimulation = numero !== null && numero === useComparaisonStore.getState().simulation;
  if (surSimulation && !sim.active) onSimulation?.();
  else if (!surSimulation && numero !== null && sim.active) sim.quitter();
}

export function Comparaison({ onSimulation }: ComparaisonProps) {
  const etats = useComparaisonStore((s) => s.etats);
  const actif = useComparaisonStore((s) => s.actif);
  const simulation = useComparaisonStore((s) => s.simulation);
  const nombre = etats.length;
  const [menu, setMenu] = useState(false);
  const [fenetre, setFenetre] = useState<TypeExport | null>(null);
  const [confirmation, setConfirmation] = useState<ActionConfirmee | null>(null);
  const racine = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const [bords, setBords] = useState({ debut: true, fin: true });
  const deroulant = nombre >= SEUIL_DEROULANT;

  const majBords = () => {
    const el = liste.current;
    if (!el) return;
    setBords({
      debut: el.scrollLeft <= 1,
      fin: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
    });
  };

  // Un état ajouté est montré : la bande défile jusqu'au bout.
  useEffect(() => {
    const el = liste.current;
    if (!el) return;
    el.scrollTo({ left: el.scrollWidth });
    majBords();
  }, [nombre]);

  // Au chargement, la timeline reprend la date de l'état actif.
  useEffect(() => {
    const { etats: tous, actif: numero } = useComparaisonStore.getState();
    const date = tous.find((e) => e.numero === numero)?.datetime;
    if (date) useUiStore.getState().setDatetime(date);
  }, []);

  // Date choisie dans la timeline : enregistrée dans l'état actif seulement. La première date
  // posée au chargement (depuis `null`) ne sert qu'à dater un état qui n'a pas encore de date.
  useEffect(
    () =>
      useUiStore.subscribe((s, avant) => {
        if (s.datetime && s.datetime !== avant.datetime)
          useComparaisonStore.getState().enregistrer(s.datetime, avant.datetime === null);
      }),
    [],
  );

  // Entrée en simulation : l'état actif devient l'état simulation (un seul). Sortie de la
  // simulation depuis l'état simulation : plus aucun état actif (y revenir rentre en simulation).
  useEffect(
    () =>
      useSimulationStore.subscribe((s, avant) => {
        const comparaison = useComparaisonStore.getState();
        if (comparaison.suspendu || s.active === avant.active) return;
        if (s.active && comparaison.actif !== null) comparaison.lierSimulation(comparaison.actif);
        if (!s.active && comparaison.actif !== null && comparaison.actif === comparaison.simulation)
          useComparaisonStore.setState({ actif: null });
      }),
    [],
  );

  // Menu : fermé par un clic ailleurs ou Échap.
  useEffect(() => {
    if (!menu) return;
    const clic = (e: PointerEvent) => {
      if (!racine.current?.contains(e.target as Node)) setMenu(false);
    };
    const touche = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('pointerdown', clic);
    document.addEventListener('keydown', touche);
    return () => {
      document.removeEventListener('pointerdown', clic);
      document.removeEventListener('keydown', touche);
    };
  }, [menu]);

  const activer = (numero: number) => {
    const ui = useUiStore.getState();
    const date = useComparaisonStore.getState().activer(numero, ui.datetime);
    if (date && date !== ui.datetime) ui.setDatetime(date);
    synchroniserSimulation(useComparaisonStore.getState().actif, onSimulation);
  };

  const executer = (action: ActionConfirmee) => {
    const comparaison = useComparaisonStore.getState();
    const ui = useUiStore.getState();
    if (action === 'supprimer') {
      const date = comparaison.supprimer();
      if (date && date !== ui.datetime) ui.setDatetime(date);
    } else {
      comparaison.reinitialiser(ui.datetime);
    }
    const apres = useComparaisonStore.getState();
    // Plus d'état simulation après une réinitialisation : on sort de la simulation.
    if (apres.simulation === null && useSimulationStore.getState().active)
      useSimulationStore.getState().quitter();
    else synchroniserSimulation(apres.actif, onSimulation);
  };

  /** Suppression / réinitialisation : confirmation, sauf « ne plus demander » coché aujourd'hui. */
  const demander = (action: ActionConfirmee) => {
    if (useComparaisonStore.getState().doitConfirmer(action)) setConfirmation(action);
    else executer(action);
  };

  const ouvrir = (type: TypeExport) => {
    setMenu(false);
    setFenetre(type);
  };

  const defiler = (sens: 1 | -1) =>
    liste.current?.scrollBy({
      left: sens * (CASES_VISIBLES - 1) * (LARGEUR_CASE + ECART),
      behavior: 'smooth',
    });

  return (
    <div ref={racine} className="comparaison" role="group" aria-label="Comparaison">
      <div className="comparaison__ancre">
        <button
          type="button"
          className="comparaison__bouton"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu((m) => !m)}
        >
          Comparaison <span aria-hidden="true">▾</span>
        </button>
        {menu && (
          <div className="comparaison__menu" role="menu">
            <button type="button" role="menuitem" onClick={() => ouvrir('images')}>
              Exporter des images
            </button>
            <button type="button" role="menuitem" onClick={() => ouvrir('tableau')}>
              Exporter en ODT / CSV
            </button>
          </div>
        )}
      </div>
      {deroulant && (
        <button
          type="button"
          className="comparaison__fleche"
          aria-label="États précédents"
          disabled={bords.debut}
          onClick={() => defiler(-1)}
        >
          ‹
        </button>
      )}
      <div
        ref={liste}
        className={deroulant ? 'comparaison__liste is-deroulant' : 'comparaison__liste'}
        style={
          deroulant
            ? { width: CASES_VISIBLES * LARGEUR_CASE + (CASES_VISIBLES - 1) * ECART }
            : undefined
        }
        onScroll={majBords}
        // Molette verticale : la bande défile horizontalement.
        onWheel={(e) => {
          if (deroulant && liste.current && Math.abs(e.deltaY) > Math.abs(e.deltaX))
            liste.current.scrollLeft += e.deltaY;
        }}
      >
        {etats.map((etat) => {
          const estSimulation = etat.numero === simulation;
          const classes = ['comparaison__case'];
          if (etat.numero === actif) classes.push('is-active');
          if (estSimulation) classes.push('is-simulation');
          const date = etat.datetime ? libelleDate(etat.datetime) : 'sans date';
          return (
            <button
              key={etat.numero}
              type="button"
              className={classes.join(' ')}
              aria-label={`${nomEtat(etat.numero)}${estSimulation ? ' (simulation)' : ''}`}
              aria-pressed={etat.numero === actif}
              title={`${nomEtat(etat.numero)}${estSimulation ? ' (simulation)' : ''} : ${date}`}
              onClick={() => activer(etat.numero)}
            >
              {etat.numero}
            </button>
          );
        })}
      </div>
      {deroulant && (
        <button
          type="button"
          className="comparaison__fleche"
          aria-label="États suivants"
          disabled={bords.fin}
          onClick={() => defiler(1)}
        >
          ›
        </button>
      )}
      <button
        type="button"
        className="comparaison__case comparaison__ajout"
        aria-label={`Ajouter l'état ${nombre + 1}`}
        title={`Ajouter l'état ${nombre + 1}`}
        onClick={() => useComparaisonStore.getState().ajouter()}
      >
        +
      </button>
      <button
        type="button"
        className="comparaison__case comparaison__icone"
        aria-label={actif === null ? "Supprimer l'état actif" : `Supprimer l'état ${actif}`}
        title={
          actif === null
            ? 'Choisissez un état à supprimer'
            : nombre <= 1
              ? 'Le dernier état ne peut pas être supprimé'
              : `Supprimer l'état ${actif}`
        }
        disabled={actif === null || nombre <= 1}
        onClick={() => demander('supprimer')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
        </svg>
      </button>
      <button
        type="button"
        className="comparaison__case comparaison__icone"
        aria-label="Réinitialiser les états"
        title="Réinitialiser : revenir aux états 1 et 2"
        onClick={() => demander('reinitialiser')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 12a8 8 0 1 0 2.34-5.66M4 4v5h5" />
        </svg>
      </button>
      {fenetre && <FenetreExport type={fenetre} onClose={() => setFenetre(null)} />}
      {confirmation && (
        <FenetreConfirmation
          titre={
            confirmation === 'supprimer' ? `Supprimer l'état ${actif}` : 'Réinitialiser les états'
          }
          message={
            confirmation === 'supprimer'
              ? `Voulez-vous vraiment supprimer l'état ${actif} ? Sa date sera perdue et les états suivants seront renumérotés.`
              : 'Voulez-vous vraiment réinitialiser ? Tous les états seront supprimés et vous reviendrez aux états 1 et 2.'
          }
          action={confirmation === 'supprimer' ? 'Supprimer' : 'Réinitialiser'}
          onAnnuler={() => setConfirmation(null)}
          onConfirmer={(nePlusDemander) => {
            if (nePlusDemander) useComparaisonStore.getState().nePlusDemander(confirmation);
            setConfirmation(null);
            executer(confirmation);
          }}
        />
      )}
    </div>
  );
}
