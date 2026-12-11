/**
 * Outil de comparaison, dans l'en-tête à droite du titre : bouton « Comparaison », puis une
 * case numérotée par état (1, 2 au départ) et « + » pour en ajouter un (3, 4, 5…).
 * À partir de 10 états, les cases deviennent un menu déroulant horizontal : une bande de
 * largeur fixe, parcourue avec les flèches ‹ › ou la molette.
 *
 * Chaque état mémorise sa date-heure : la case cliquée devient l'état actif, la timeline passe à
 * sa date, et tant qu'il est actif la date choisie dans la timeline est enregistrée dans cet état
 * seulement. Le bouton « Comparaison » ouvre un menu : export d'images ou d'un tableau ODT / CSV.
 */
import { useEffect, useRef, useState } from 'react';
import { FenetreExport, type TypeExport } from '../comparaison/FenetreExport';
import { libelleDate, useComparaisonStore } from '../comparaison/store';
import { useUiStore } from '../store/uiStore';
import './comparaison.css';

/** À partir de ce nombre d'états, les cases défilent dans une bande. */
export const SEUIL_DEROULANT = 10;
/** Cases visibles à la fois dans la bande déroulante. */
const CASES_VISIBLES = 8;
/** Largeur d'une case et écart entre deux cases (px), comme dans comparaison.css. */
const LARGEUR_CASE = 30;
const ECART = 6;

export function Comparaison() {
  const etats = useComparaisonStore((s) => s.etats);
  const actif = useComparaisonStore((s) => s.actif);
  const nombre = etats.length;
  const [menu, setMenu] = useState(false);
  const [fenetre, setFenetre] = useState<TypeExport | null>(null);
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

  // Un état ajouté est montrée : la bande défile jusqu'au bout.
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
  // posée au chargement (depuis `null`) n'est pas un choix de l'utilisateur.
  useEffect(
    () =>
      useUiStore.subscribe((s, avant) => {
        if (s.datetime && avant.datetime !== null && s.datetime !== avant.datetime)
          useComparaisonStore.getState().enregistrer(s.datetime);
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
        {etats.map((etat) => (
          <button
            key={etat.numero}
            type="button"
            className={`comparaison__case${etat.numero === actif ? ' is-active' : ''}`}
            aria-label={`État ${etat.numero}`}
            aria-pressed={etat.numero === actif}
            title={`État ${etat.numero} : ${etat.datetime ? libelleDate(etat.datetime) : 'sans date'}`}
            onClick={() => activer(etat.numero)}
          >
            {etat.numero}
          </button>
        ))}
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
      {fenetre && <FenetreExport type={fenetre} onClose={() => setFenetre(null)} />}
    </div>
  );
}
