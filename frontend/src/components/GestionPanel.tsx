import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys, useGroupesElectrogenes } from '../api/queries';
import { api } from '../api/endpoints';
import type { GroupeElectrogene } from '../types/api';

type Tab = 'groupes' | 'postes' | 'lignes';

const TAB_LABELS: Record<Tab, string> = {
  groupes: 'Groupes élec.',
  postes: 'Postes HTA',
  lignes: 'Lignes HTA',
};

export function GestionPanel() {
  const [tab, setTab] = useState<Tab>('groupes');

  return (
    <fieldset className="panel gestion-panel">
      <legend className="panel__title">
        Gestion du réseau
      </legend>
      <div className="gestion-tabs">
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
          <button
            key={t}
            className={`gestion-tab ${tab === t ? 'gestion-tab--active' : ''}`}
            onClick={() => setTab(t)}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>
      {tab === 'groupes' && <GroupesTab />}
      {tab === 'postes' && <PostesTab />}
      {tab === 'lignes' && <LignesTab />}
    </fieldset>
  );
}

/* ---------- Groupes électrogènes ---------- */

function GroupesTab() {
  const { data: groupes, isPending } = useGroupesElectrogenes();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.supprimerGroupeElectrogene(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.groupesElectrogenes }),
  });

  const createMut = useMutation({
    mutationFn: (body: Parameters<typeof api.creerGroupeElectrogene>[0]) =>
      api.creerGroupeElectrogene(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.groupesElectrogenes });
      setShowForm(false);
    },
  });

  const handleCreate = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      createMut.mutate({
        id: fd.get('id') as string,
        poste_htb_id: fd.get('poste_htb_id') as string,
        nom: fd.get('nom') as string,
        puissance_kw: Number(fd.get('puissance_kw')),
        type_carburant: fd.get('type_carburant') as 'diesel' | 'gaz' | 'fioul',
        autonomie_h: Number(fd.get('autonomie_h')),
        mobile: 0,
        lat: Number(fd.get('lat')) || null,
        lon: Number(fd.get('lon')) || null,
      });
    },
    [createMut],
  );

  if (isPending) return <p className="gestion-hint">Chargement…</p>;

  return (
    <div className="gestion-content">
      <div className="gestion-toolbar">
        <span>{groupes?.length ?? 0} groupes</span>
        <button className="gestion-btn gestion-btn--add" onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Annuler' : '+ Ajouter'}
        </button>
      </div>
      {showForm && (
        <form className="gestion-form" onSubmit={handleCreate}>
          <input name="id" placeholder="ID (ex: GE-0100)" required />
          <input name="poste_htb_id" placeholder="Poste HTB (ex: Poste01)" required />
          <input name="nom" placeholder="Nom" required />
          <input name="puissance_kw" type="number" placeholder="Puissance (kW)" required />
          <select name="type_carburant" required>
            <option value="diesel">Diesel</option>
            <option value="gaz">Gaz</option>
            <option value="fioul">Fioul</option>
          </select>
          <input name="autonomie_h" type="number" placeholder="Autonomie (h)" required />
          <input name="lat" type="number" step="any" placeholder="Latitude" />
          <input name="lon" type="number" step="any" placeholder="Longitude" />
          <button type="submit" className="gestion-btn gestion-btn--add" disabled={createMut.isPending}>
            Créer
          </button>
        </form>
      )}
      <ul className="gestion-list">
        {groupes?.map((g: GroupeElectrogene) => (
          <li key={g.id} className="gestion-item">
            <div className="gestion-item__info">
              <strong>{g.nom}</strong>
              <small>
                {g.puissance_kw} kW · {g.type_carburant} · {g.autonomie_h}h
              </small>
            </div>
            <button
              className="gestion-btn gestion-btn--del"
              onClick={() => deleteMut.mutate(g.id)}
              disabled={deleteMut.isPending}
              title="Supprimer"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Postes HTA ---------- */

function PostesTab() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);

  const createMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.creerGroupeElectrogene(body as never).catch(() =>
        fetch(`${import.meta.env.VITE_API_URL}/hta/postes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }).then((r) => r.json()),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.htaGeometrie });
      setShowForm(false);
    },
  });

  const handleCreate = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      createMut.mutate({
        id: fd.get('id') as string,
        poste_htb_id: fd.get('poste_htb_id') as string,
        tension_kv: Number(fd.get('tension_kv')) || 20,
        puissance_mva: Number(fd.get('puissance_mva')),
        lat: Number(fd.get('lat')) || null,
        lon: Number(fd.get('lon')) || null,
      });
    },
    [createMut],
  );

  return (
    <div className="gestion-content">
      <div className="gestion-toolbar">
        <button className="gestion-btn gestion-btn--add" onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Annuler' : '+ Ajouter un poste'}
        </button>
      </div>
      {showForm && (
        <form className="gestion-form" onSubmit={handleCreate}>
          <input name="id" placeholder="ID (ex: PHTA-Poste01-03)" required />
          <input name="poste_htb_id" placeholder="Poste HTB (ex: Poste01)" required />
          <input name="tension_kv" type="number" step="any" placeholder="Tension kV" defaultValue={20} />
          <input name="puissance_mva" type="number" step="any" placeholder="Puissance MVA" required />
          <input name="lat" type="number" step="any" placeholder="Latitude" />
          <input name="lon" type="number" step="any" placeholder="Longitude" />
          <button type="submit" className="gestion-btn gestion-btn--add" disabled={createMut.isPending}>
            Créer
          </button>
        </form>
      )}
    </div>
  );
}

/* ---------- Lignes HTA ---------- */

function LignesTab() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);

  const createMut = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      fetch(`${import.meta.env.VITE_API_URL}/hta/lignes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.htaGeometrie });
      setShowForm(false);
    },
  });

  const handleCreate = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      createMut.mutate({
        id: fd.get('id') as string,
        depart_id: fd.get('depart_id') as string,
        origine: fd.get('origine') as string,
        extremite: fd.get('extremite') as string,
        longueur_km: Number(fd.get('longueur_km')),
        section_mm2: Number(fd.get('section_mm2')),
        materiau: fd.get('materiau') as string,
        aerien: Number(fd.get('aerien')),
        tension_kv: Number(fd.get('tension_kv')) || 20,
        capacite_mva: Number(fd.get('capacite_mva')),
        extremite_lat: Number(fd.get('extremite_lat')) || null,
        extremite_lon: Number(fd.get('extremite_lon')) || null,
      });
    },
    [createMut],
  );

  return (
    <div className="gestion-content">
      <div className="gestion-toolbar">
        <button className="gestion-btn gestion-btn--add" onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Annuler' : '+ Ajouter une ligne'}
        </button>
      </div>
      {showForm && (
        <form className="gestion-form" onSubmit={handleCreate}>
          <input name="id" placeholder="ID (ex: LHTA-999001)" required />
          <input name="depart_id" placeholder="Départ (ex: DEP-...)" required />
          <input name="origine" placeholder="Noeud origine" required />
          <input name="extremite" placeholder="Noeud extrémité" required />
          <input name="longueur_km" type="number" step="any" placeholder="Longueur (km)" required />
          <input name="section_mm2" type="number" step="any" placeholder="Section (mm²)" required />
          <select name="materiau" required>
            <option value="aluminium">Aluminium</option>
            <option value="cuivre">Cuivre</option>
          </select>
          <select name="aerien">
            <option value="1">Aérien</option>
            <option value="0">Souterrain</option>
          </select>
          <input name="tension_kv" type="number" step="any" placeholder="Tension kV" defaultValue={20} />
          <input name="capacite_mva" type="number" step="any" placeholder="Capacité MVA" required />
          <input name="extremite_lat" type="number" step="any" placeholder="Lat. extrémité" />
          <input name="extremite_lon" type="number" step="any" placeholder="Lon. extrémité" />
          <button type="submit" className="gestion-btn gestion-btn--add" disabled={createMut.isPending}>
            Créer
          </button>
        </form>
      )}
    </div>
  );
}
