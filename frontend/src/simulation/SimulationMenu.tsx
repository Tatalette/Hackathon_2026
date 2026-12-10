/**
 * Menu contextuel du mode simulation (clic droit) : ajouter un poste sur la carte ; renommer,
 * déplacer, relier, faire source ou supprimer un poste ; mettre hors service ou supprimer une
 * ligne. Se ferme par Échap, un clic ailleurs ou une fois l'action choisie.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NetworkState } from '../types/api';
import { ligneLabel, type StationNames, stationLabel } from '../utils/placeNames';
import { type SimMenu, useSimulationStore } from './store';

interface SimulationMenuProps {
  menu: SimMenu;
  names: StationNames;
  state: NetworkState | undefined;
}

/** Marge minimale entre le menu et le bord de la fenêtre (px). */
const MARGE_PX = 8;

export function SimulationMenu({ menu, names, state }: SimulationMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const fermer = useSimulationStore((s) => s.fermerMenu);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  // Le menu s'ouvre sous la souris, mais reste dans la fenêtre.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(MARGE_PX, Math.min(menu.x, window.innerWidth - width - MARGE_PX)),
      top: Math.max(MARGE_PX, Math.min(menu.y, window.innerHeight - height - MARGE_PX)),
    });
  }, [menu]);

  // Clic ailleurs : fermeture (le clic droit sur la carte rouvre aussitôt un autre menu).
  useEffect(() => {
    const dehors = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) fermer();
    };
    document.addEventListener('pointerdown', dehors, true);
    return () => document.removeEventListener('pointerdown', dehors, true);
  }, [fermer]);

  return (
    <div
      ref={ref}
      className="sim-menu"
      role="menu"
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.cible.kind === 'carte' && <MenuCarte lngLat={menu.cible.lngLat} menu={menu} />}
      {menu.cible.kind === 'poste' && (
        <MenuPoste id={menu.cible.id} renommer={menu.cible.renommer ?? false} names={names} />
      )}
      {menu.cible.kind === 'ligne' && <MenuLigne id={menu.cible.id} names={names} state={state} />}
    </div>
  );
}

function Item({
  label,
  onClick,
  danger = false,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={danger ? 'sim-menu__item sim-menu__item--danger' : 'sim-menu__item'}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function MenuCarte({ lngLat, menu }: { lngLat: [number, number]; menu: SimMenu }) {
  const ajouterPoste = useSimulationStore((s) => s.ajouterPoste);
  const ouvrirMenu = useSimulationStore((s) => s.ouvrirMenu);
  return (
    <>
      <p className="sim-menu__titre">Carte</p>
      <Item
        label="Ajouter un poste ici"
        onClick={() => {
          const id = ajouterPoste(lngLat);
          // On propose aussitôt de nommer le nouveau poste.
          if (id)
            ouvrirMenu({ x: menu.x, y: menu.y, cible: { kind: 'poste', id, renommer: true } });
        }}
      />
    </>
  );
}

function MenuPoste({
  id,
  renommer,
  names,
}: {
  id: string;
  renommer: boolean;
  names: StationNames;
}) {
  const poste = useSimulationStore((s) => s.reseau?.postes.find((p) => p.id === id));
  const s = useSimulationStore.getState();
  const [edition, setEdition] = useState(renommer);
  const [nom, setNom] = useState(poste?.name ?? stationLabel(id, names));
  if (!poste) return null;

  if (edition) {
    return (
      <form
        className="sim-menu__renommer"
        onSubmit={(e) => {
          e.preventDefault();
          s.renommerPoste(id, nom);
          s.fermerMenu();
        }}
      >
        <label className="sim-menu__titre" htmlFor="sim-nom">
          Nom du poste
        </label>
        <input
          id="sim-nom"
          className="sim-menu__champ"
          value={nom}
          maxLength={40}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setNom(e.target.value)}
        />
        <div className="sim-menu__actions">
          <button type="button" className="sim-menu__bouton" onClick={() => s.fermerMenu()}>
            Annuler
          </button>
          <button type="submit" className="sim-menu__bouton sim-menu__bouton--ok">
            Renommer
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
      <p className="sim-menu__titre">
        {poste.name}
        {poste.is_source && <span className="sim-menu__badge">Source</span>}
      </p>
      <Item label="Renommer…" onClick={() => setEdition(true)} />
      <Item
        label="Déplacer"
        onClick={() => s.setOutil({ kind: 'deplacer', id, depuis: [poste.lon, poste.lat] })}
      />
      <Item
        label="Relier à un autre poste"
        onClick={() => s.setOutil({ kind: 'relier', depuis: id })}
      />
      <Item
        label={poste.is_source ? 'Retirer comme source' : 'Définir comme source'}
        onClick={() => {
          s.basculerSource(id);
          s.fermerMenu();
        }}
      />
      <hr className="sim-menu__separateur" />
      <Item
        label="Supprimer le poste et ses lignes"
        danger
        onClick={() => {
          s.supprimerPoste(id);
          s.fermerMenu();
        }}
      />
    </>
  );
}

function MenuLigne({
  id,
  names,
  state,
}: {
  id: string;
  names: StationNames;
  state: NetworkState | undefined;
}) {
  const ligne = useSimulationStore((s) => s.reseau?.lignes.find((l) => l.id === id));
  const s = useSimulationStore.getState();
  if (!ligne) return null;
  const enService = (state?.lignes.find((l) => l.id === id)?.etat ?? 'disponible') === 'disponible';
  const action = (f: () => void) => () => {
    f();
    s.fermerMenu();
  };
  return (
    <>
      <p className="sim-menu__titre">{ligneLabel(ligne.posteA, ligne.posteB, names)}</p>
      <Item
        label={enService ? 'Mettre hors service' : 'Remettre en service'}
        onClick={action(() => s.forcerLigne(id, enService))}
      />
      {ligne.horsService !== null && ligne.origine && (
        <Item
          label="Suivre l’état de la timeline"
          onClick={action(() => s.forcerLigne(id, null))}
        />
      )}
      <hr className="sim-menu__separateur" />
      <Item label="Supprimer la ligne" danger onClick={action(() => s.supprimerLigne(id))} />
    </>
  );
}
