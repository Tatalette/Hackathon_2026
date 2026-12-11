/**
 * Menu contextuel du mode simulation (clic droit) : ajouter un poste ou un groupe électrogène
 * fictif (nom, coordonnées…) ; modifier, déplacer, relier, faire source ou supprimer un poste ;
 * consigner (dates, raison), mettre hors service ou supprimer une ligne ; modifier ou supprimer un groupe électrogène.
 * Se ferme par Échap, un clic ailleurs ou une fois l'action choisie.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GroupeElectrogene, NetworkState } from '../types/api';
import { ligneLabel, type StationNames, stationLabel } from '../utils/placeNames';
import { ConsignationForm } from '../components/ConsignationForm';
import { DECALAGE_GROUPE, groupeParDefaut, posteLePlusProche } from './model';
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

  // Le menu s'ouvre sous la souris, mais reste dans la fenêtre (y compris quand son contenu
  // change de taille : passage au formulaire, choix poste / groupe).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const placer = () => {
      const { width, height } = el.getBoundingClientRect();
      const left = Math.max(MARGE_PX, Math.min(menu.x, window.innerWidth - width - MARGE_PX));
      const top = Math.max(MARGE_PX, Math.min(menu.y, window.innerHeight - height - MARGE_PX));
      setPos((p) => (p.left === left && p.top === top ? p : { left, top }));
    };
    placer();
    const obs = new ResizeObserver(placer);
    obs.observe(el);
    return () => obs.disconnect();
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
      {menu.cible.kind === 'carte' && (
        <MenuCarte
          lngLat={menu.cible.lngLat}
          groupe={menu.cible.groupe ?? false}
          poste={menu.cible.poste ?? null}
        />
      )}
      {menu.cible.kind === 'groupe' && (
        <MenuGroupe id={menu.cible.id} edition={menu.cible.edition ?? false} />
      )}
      {menu.cible.kind === 'poste' && (
        <MenuPoste
          id={menu.cible.id}
          edition={menu.cible.edition ?? false}
          names={names}
          menuX={menu.x}
          menuY={menu.y}
        />
      )}
      {menu.cible.kind === 'ligne' && <MenuLigne id={menu.cible.id} names={names} state={state} />}
    </div>
  );
}

function Item({
  label,
  onClick,
  danger = false,
  raccourci,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  /** Touche équivalente, rappelée à droite (sur l'élément sélectionné ou survolé). */
  raccourci?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={danger ? 'sim-menu__item sim-menu__item--danger' : 'sim-menu__item'}
      onClick={onClick}
      aria-keyshortcuts={raccourci ? RACCOURCIS_ARIA[raccourci] : undefined}
    >
      <span>{label}</span>
      {raccourci && <kbd className="sim-menu__touche">{raccourci}</kbd>}
    </button>
  );
}

/** Noms des touches pour les lecteurs d'écran. */
const RACCOURCIS_ARIA: Record<string, string> = {
  M: 'M',
  L: 'L',
  '⌫': 'Backspace Delete',
};

/** Coordonnée saisie en français ou non (« 42,15 » ou « 42.15 ») ; `null` si invalide. */
function lireCoordonnee(texte: string, max: number): number | null {
  const v = Number(texte.trim().replace(',', '.'));
  return texte.trim() !== '' && Number.isFinite(v) && Math.abs(v) <= max ? v : null;
}

/** Affichage d'une coordonnée : 5 décimales (≈ 1 m), virgule décimale. */
const formatCoord = (v: number) => v.toFixed(5).replace('.', ',');

interface PosteFormValeurs {
  name: string;
  lon: number;
  lat: number;
  is_source: boolean;
}

/**
 * Formulaire d'un poste : nom, latitude, longitude (pré-remplies, modifiables) et source.
 * Sert à la création (clic droit sur la carte) et à la modification d'un poste.
 */
function PosteForm({
  titre,
  initial,
  valider,
  onValider,
}: {
  titre: string;
  initial: PosteFormValeurs;
  valider: string;
  onValider: (v: PosteFormValeurs) => void;
}) {
  const fermer = useSimulationStore((s) => s.fermerMenu);
  const [nom, setNom] = useState(initial.name);
  const [lat, setLat] = useState(formatCoord(initial.lat));
  const [lon, setLon] = useState(formatCoord(initial.lon));
  const [source, setSource] = useState(initial.is_source);
  const latV = lireCoordonnee(lat, 90);
  const lonV = lireCoordonnee(lon, 180);
  const valide = latV !== null && lonV !== null;
  return (
    <form
      className="sim-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (latV === null || lonV === null) return;
        onValider({ name: nom, lat: latV, lon: lonV, is_source: source });
        fermer();
      }}
    >
      <p className="sim-menu__titre">{titre}</p>
      <label className="sim-form__champ">
        <span>Nom</span>
        <input
          className="sim-menu__champ"
          value={nom}
          maxLength={40}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setNom(e.target.value)}
        />
      </label>
      <div className="sim-form__ligne">
        <label className="sim-form__champ">
          <span>Latitude (°N)</span>
          <input
            className="sim-menu__champ"
            inputMode="decimal"
            value={lat}
            aria-invalid={latV === null}
            onChange={(e) => setLat(e.target.value)}
          />
        </label>
        <label className="sim-form__champ">
          <span>Longitude (°E)</span>
          <input
            className="sim-menu__champ"
            inputMode="decimal"
            value={lon}
            aria-invalid={lonV === null}
            onChange={(e) => setLon(e.target.value)}
          />
        </label>
      </div>
      <label className="sim-form__case">
        <input type="checkbox" checked={source} onChange={(e) => setSource(e.target.checked)} />
        Poste source (alimente le réseau)
      </label>
      <div className="sim-menu__actions">
        <button type="button" className="sim-menu__bouton" onClick={fermer}>
          Annuler
        </button>
        <button type="submit" className="sim-menu__bouton sim-menu__bouton--ok" disabled={!valide}>
          {valider}
        </button>
      </div>
    </form>
  );
}

/**
 * Clic droit sur la carte : création d'un poste ou d'un groupe électrogène fictif, coordonnées
 * du clic pré-remplies.
 */
function MenuCarte({
  lngLat,
  groupe,
  poste,
}: {
  lngLat: [number, number];
  groupe: boolean;
  poste: string | null;
}) {
  const ajouterPoste = useSimulationStore((s) => s.ajouterPoste);
  const ajouterGroupe = useSimulationStore((s) => s.ajouterGroupe);
  const [quoi, setQuoi] = useState<'poste' | 'groupe'>(groupe ? 'groupe' : 'poste');
  const [nom] = useState(() => useSimulationStore.getState().nomParDefaut());
  const [nomGroupe] = useState(() => useSimulationStore.getState().nomGroupeParDefaut());
  const [rattache] = useState(() => {
    const reseau = useSimulationStore.getState().reseau;
    return poste ?? (reseau ? posteLePlusProche(reseau, lngLat) : '');
  });
  return (
    <>
      {/* Depuis un poste, on ajoute forcément un groupe : pas de choix. */}
      {!poste && (
        <div className="segmented sim-menu__choix" role="radiogroup" aria-label="Élément à ajouter">
          {(['poste', 'groupe'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={quoi === k}
              className={quoi === k ? 'segmented__item is-active' : 'segmented__item'}
              onClick={() => setQuoi(k)}
            >
              {k === 'poste' ? 'Poste' : 'Groupe électrogène'}
            </button>
          ))}
        </div>
      )}
      {quoi === 'poste' ? (
        <PosteForm
          titre="Nouveau poste"
          initial={{ name: nom, lon: lngLat[0], lat: lngLat[1], is_source: false }}
          valider="Ajouter"
          onValider={(v) => ajouterPoste(v)}
        />
      ) : (
        <GroupeForm
          titre="Nouveau groupe électrogène fictif"
          initial={groupeParDefaut(nomGroupe, rattache, lngLat)}
          valider="Ajouter"
          onValider={(v) => ajouterGroupe(v)}
        />
      )}
    </>
  );
}

const CARBURANTS: Record<GroupeElectrogene['type_carburant'], string> = {
  diesel: 'Diesel',
  gaz: 'Gaz',
  fioul: 'Fioul',
};
const ETATS_GROUPE: Record<GroupeElectrogene['etat'], string> = {
  disponible: 'Disponible',
  en_marche: 'En marche',
  maintenance: 'Maintenance',
  hors_service: 'Hors service',
};

type GroupeValeurs = Omit<GroupeElectrogene, 'id'>;

/** Nombre entier positif saisi ; `null` si invalide. */
function lireEntier(texte: string): number | null {
  const v = Number(texte.trim().replace(',', '.'));
  return texte.trim() !== '' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

/** Formulaire d'un groupe électrogène : rattachement, puissance, carburant, autonomie, état… */
function GroupeForm({
  titre,
  initial,
  valider,
  onValider,
}: {
  titre: string;
  initial: GroupeValeurs;
  valider: string;
  onValider: (v: GroupeValeurs) => void;
}) {
  const fermer = useSimulationStore((s) => s.fermerMenu);
  const postes = useSimulationStore((s) => s.reseau?.postes ?? []);
  const [nom, setNom] = useState(initial.nom);
  const [poste, setPoste] = useState(initial.poste_htb_id);
  const [puissance, setPuissance] = useState(String(initial.puissance_kw));
  const [carburant, setCarburant] = useState(initial.type_carburant);
  const [autonomie, setAutonomie] = useState(String(initial.autonomie_h));
  const [etat, setEtat] = useState(initial.etat);
  const [mobile, setMobile] = useState(initial.mobile !== 0);
  const [lat, setLat] = useState(initial.lat === null ? '' : formatCoord(initial.lat));
  const [lon, setLon] = useState(initial.lon === null ? '' : formatCoord(initial.lon));
  const puissanceV = lireEntier(puissance);
  const autonomieV = lireEntier(autonomie);
  const latV = lireCoordonnee(lat, 90);
  const lonV = lireCoordonnee(lon, 180);
  const valide =
    puissanceV !== null && puissanceV > 0 && autonomieV !== null && latV !== null && lonV !== null;
  const tries = [...postes].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return (
    <form
      className="sim-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valide) return;
        onValider({
          nom,
          poste_htb_id: poste,
          puissance_kw: puissanceV,
          type_carburant: carburant,
          autonomie_h: autonomieV,
          mobile: mobile ? 1 : 0,
          etat,
          lat: latV,
          lon: lonV,
        });
        fermer();
      }}
    >
      <p className="sim-menu__titre">{titre}</p>
      <label className="sim-form__champ">
        <span>Nom</span>
        <input
          className="sim-menu__champ"
          value={nom}
          maxLength={50}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setNom(e.target.value)}
        />
      </label>
      <label className="sim-form__champ">
        <span>Poste HTB rattaché</span>
        <select
          className="sim-menu__champ"
          value={poste}
          onChange={(e) => setPoste(e.target.value)}
        >
          {tries.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="sim-form__ligne">
        <label className="sim-form__champ">
          <span>Puissance (kW)</span>
          <input
            className="sim-menu__champ"
            inputMode="numeric"
            value={puissance}
            aria-invalid={puissanceV === null || puissanceV <= 0}
            onChange={(e) => setPuissance(e.target.value)}
          />
        </label>
        <label className="sim-form__champ">
          <span>Autonomie (h)</span>
          <input
            className="sim-menu__champ"
            inputMode="numeric"
            value={autonomie}
            aria-invalid={autonomieV === null}
            onChange={(e) => setAutonomie(e.target.value)}
          />
        </label>
      </div>
      <div className="sim-form__ligne">
        <label className="sim-form__champ">
          <span>Carburant</span>
          <select
            className="sim-menu__champ"
            value={carburant}
            onChange={(e) => setCarburant(e.target.value as GroupeValeurs['type_carburant'])}
          >
            {Object.entries(CARBURANTS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="sim-form__champ">
          <span>État</span>
          <select
            className="sim-menu__champ"
            value={etat}
            onChange={(e) => setEtat(e.target.value as GroupeValeurs['etat'])}
          >
            {Object.entries(ETATS_GROUPE).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="sim-form__ligne">
        <label className="sim-form__champ">
          <span>Latitude (°N)</span>
          <input
            className="sim-menu__champ"
            inputMode="decimal"
            value={lat}
            aria-invalid={latV === null}
            onChange={(e) => setLat(e.target.value)}
          />
        </label>
        <label className="sim-form__champ">
          <span>Longitude (°E)</span>
          <input
            className="sim-menu__champ"
            inputMode="decimal"
            value={lon}
            aria-invalid={lonV === null}
            onChange={(e) => setLon(e.target.value)}
          />
        </label>
      </div>
      <label className="sim-form__case">
        <input type="checkbox" checked={mobile} onChange={(e) => setMobile(e.target.checked)} />
        Groupe mobile
      </label>
      <div className="sim-menu__actions">
        <button type="button" className="sim-menu__bouton" onClick={fermer}>
          Annuler
        </button>
        <button type="submit" className="sim-menu__bouton sim-menu__bouton--ok" disabled={!valide}>
          {valider}
        </button>
      </div>
    </form>
  );
}

/** Clic droit sur un groupe électrogène : modifier ou supprimer. */
function MenuGroupe({ id, edition: editionInitiale }: { id: string; edition: boolean }) {
  const groupe = useSimulationStore((s) => s.reseau?.groupes.find((g) => g.id === id));
  const poste = useSimulationStore((s) =>
    s.reseau?.postes.find((p) => p.id === groupe?.poste_htb_id),
  );
  const s = useSimulationStore.getState();
  const [edition, setEdition] = useState(editionInitiale);
  if (!groupe) return null;
  if (edition) {
    return (
      <GroupeForm
        titre={`Modifier ${groupe.nom}`}
        initial={groupe}
        valider="Enregistrer"
        onValider={(v) => s.modifierGroupe(id, v)}
      />
    );
  }
  return (
    <>
      <p className="sim-menu__titre">{groupe.nom}</p>
      <p className="sim-menu__coords">
        {groupe.puissance_kw} kW · {CARBURANTS[groupe.type_carburant]} · {groupe.autonomie_h} h ·{' '}
        {ETATS_GROUPE[groupe.etat]}
        {poste ? ` · ${poste.name}` : ''}
      </p>
      <Item label="Modifier…" onClick={() => setEdition(true)} />
      <Item
        label="Déplacer"
        raccourci="M"
        onClick={() => {
          s.memoriser(); // le déplacement entier compte pour une étape d'historique
          s.setOutil({ kind: 'deplacerGroupe', id });
        }}
      />
      <hr className="sim-menu__separateur" />
      <Item
        label="Supprimer le groupe"
        raccourci="⌫"
        danger
        onClick={() => {
          s.supprimerGroupe(id);
          s.fermerMenu();
        }}
      />
    </>
  );
}

function MenuPoste({
  id,
  edition: editionInitiale,
  names,
  menuX,
  menuY,
}: {
  id: string;
  edition: boolean;
  names: StationNames;
  /** Position du menu, reprise par le formulaire de groupe électrogène. */
  menuX: number;
  menuY: number;
}) {
  const poste = useSimulationStore((s) => s.reseau?.postes.find((p) => p.id === id));
  const s = useSimulationStore.getState();
  const [edition, setEdition] = useState(editionInitiale);
  if (!poste) return null;

  if (edition) {
    return (
      <PosteForm
        titre={`Modifier ${stationLabel(id, names)}`}
        initial={poste}
        valider="Enregistrer"
        onValider={(v) => s.modifierPoste(id, v)}
      />
    );
  }

  return (
    <>
      <p className="sim-menu__titre">
        {poste.name}
        {poste.is_source && <span className="sim-menu__badge">Source</span>}
      </p>
      <p className="sim-menu__coords">
        {formatCoord(poste.lat)} °N · {formatCoord(poste.lon)} °E
      </p>
      <Item label="Modifier (nom, coordonnées)…" onClick={() => setEdition(true)} />
      <Item
        label="Déplacer"
        raccourci="M"
        onClick={() => {
          s.memoriser(); // le déplacement entier compte pour une étape d'historique
          s.setOutil({ kind: 'deplacer', id, depuis: [poste.lon, poste.lat] });
        }}
      />
      <Item
        label="Relier à un autre poste"
        raccourci="L"
        onClick={() => s.setOutil({ kind: 'relier', depuis: id })}
      />
      <Item
        label="Ajouter un groupe électrogène"
        onClick={() =>
          s.ouvrirMenu({
            x: menuX,
            y: menuY,
            cible: {
              kind: 'carte',
              groupe: true,
              poste: id,
              lngLat: [poste.lon + DECALAGE_GROUPE[0], poste.lat + DECALAGE_GROUPE[1]],
            },
          })
        }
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
        raccourci="⌫"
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
  const [consigner, setConsigner] = useState(false);
  if (!ligne) return null;
  const label = ligneLabel(ligne.posteA, ligne.posteB, names);
  // Seule une ligne du réseau réel se consigne (une ligne ajoutée en simulation n'existe pas
  // côté backend).
  const ligneReelle = ligne.origine?.id ?? null;
  if (consigner && ligneReelle) {
    return (
      <ConsignationForm
        ligneId={ligneReelle}
        titre={`Consigner ${label}`}
        onFermer={s.fermerMenu}
        // Une ligne forcée (en ou hors service) ignore la timeline : elle ne montrerait pas la
        // consignation. Consignée, elle suit de nouveau la timeline, donc ses dates.
        onConsignee={() => {
          if (ligne.horsService !== null) s.forcerLigne(id, null);
        }}
      />
    );
  }
  const enService = (state?.lignes.find((l) => l.id === id)?.etat ?? 'disponible') === 'disponible';
  const action = (f: () => void) => () => {
    f();
    s.fermerMenu();
  };
  return (
    <>
      <p className="sim-menu__titre">{label}</p>
      {ligneReelle && <Item label="Consigner la ligne…" onClick={() => setConsigner(true)} />}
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
      <Item
        label="Supprimer la ligne"
        raccourci="⌫"
        danger
        onClick={action(() => s.supprimerLigne(id))}
      />
    </>
  );
}
