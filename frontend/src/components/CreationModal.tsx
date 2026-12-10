import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queries';
import { api } from '../api/endpoints';
import { useUiStore } from '../store/uiStore';

export function CreationModal() {
  const modal = useUiStore((s) => s.creationModal);
  const close = useUiStore((s) => s.closeCreationModal);

  if (!modal) return null;

  return (
    <div className="modal-overlay" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <h3 className="modal__title">
            {modal.type === 'groupe' && 'Nouveau groupe électrogène'}
            {modal.type === 'poste' && 'Nouveau poste'}
            {modal.type === 'ligneHtb' && 'Nouvelle ligne HTB'}
            {modal.type === 'ligneHta' && 'Nouvelle ligne HTA'}
          </h3>
          <button className="modal__close" onClick={close}>✕</button>
        </div>
        {modal.type === 'groupe' && <GroupeForm lat={modal.lat} lon={modal.lon} onDone={close} />}
        {modal.type === 'poste' && <PosteForm lat={modal.lat} lon={modal.lon} onDone={close} />}
        {modal.type === 'ligneHtb' && <LigneHtbForm lat={modal.lat} lon={modal.lon} fromLat={modal.fromLat} fromLon={modal.fromLon} fromId={modal.fromId} onDone={close} />}
        {modal.type === 'ligneHta' && <LigneForm lat={modal.lat} lon={modal.lon} fromLat={modal.fromLat} fromLon={modal.fromLon} fromId={modal.fromId} onDone={close} />}
      </div>
    </div>
  );
}

function GroupeForm({ lat, lon, onDone }: { lat: number; lon: number; onDone: () => void }) {
  const queryClient = useQueryClient();
  const mut = useMutation({
    mutationFn: (body: Parameters<typeof api.creerGroupeElectrogene>[0]) =>
      api.creerGroupeElectrogene(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.groupesElectrogenes });
      onDone();
    },
  });

  const handleSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      mut.mutate({
        id: fd.get('id') as string,
        poste_htb_id: fd.get('poste_htb_id') as string,
        nom: fd.get('nom') as string,
        puissance_kw: Number(fd.get('puissance_kw')),
        type_carburant: fd.get('type_carburant') as 'diesel' | 'gaz' | 'fioul',
        autonomie_h: Number(fd.get('autonomie_h')),
        mobile: 0,
        lat: Number(fd.get('lat')),
        lon: Number(fd.get('lon')),
      });
    },
    [mut],
  );

  return (
    <form className="modal__form" onSubmit={handleSubmit}>
      <label>ID <input name="id" placeholder="GE-0100" required /></label>
      <label>Poste HTB <input name="poste_htb_id" placeholder="Poste01" required /></label>
      <label>Nom <input name="nom" placeholder="Groupe diesel St-Pierre" required /></label>
      <label>Puissance (kW) <input name="puissance_kw" type="number" required /></label>
      <label>Carburant
        <select name="type_carburant" required>
          <option value="diesel">Diesel</option>
          <option value="gaz">Gaz</option>
          <option value="fioul">Fioul</option>
        </select>
      </label>
      <label>Autonomie (h) <input name="autonomie_h" type="number" required /></label>
      <div className="modal__row">
        <label>Latitude <input name="lat" type="number" step="any" defaultValue={lat.toFixed(6)} required /></label>
        <label>Longitude <input name="lon" type="number" step="any" defaultValue={lon.toFixed(6)} required /></label>
      </div>
      <button type="submit" className="modal__submit" disabled={mut.isPending}>
        {mut.isPending ? 'Création…' : 'Créer'}
      </button>
      {mut.isError && <p className="modal__error">Erreur : {String(mut.error)}</p>}
    </form>
  );
}

function PosteForm({ lat, lon, onDone }: { lat: number; lon: number; onDone: () => void }) {
  const queryClient = useQueryClient();
  const mut = useMutation({
    mutationFn: (body: Parameters<typeof api.creerPosteHta>[0]) => api.creerPosteHta(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.htaGeometrie });
      onDone();
    },
  });

  const handleSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      mut.mutate({
        id: fd.get('id') as string,
        poste_htb_id: fd.get('poste_htb_id') as string,
        tension_kv: Number(fd.get('tension_kv')) || 20,
        puissance_mva: Number(fd.get('puissance_mva')),
        lat: Number(fd.get('lat')),
        lon: Number(fd.get('lon')),
      });
    },
    [mut],
  );

  return (
    <form className="modal__form" onSubmit={handleSubmit}>
      <label>ID <input name="id" placeholder="PHTA-Poste01-03" required /></label>
      <label>Poste HTB <input name="poste_htb_id" placeholder="Poste01" required /></label>
      <label>Tension (kV) <input name="tension_kv" type="number" step="any" defaultValue={20} /></label>
      <label>Puissance (MVA) <input name="puissance_mva" type="number" step="any" required /></label>
      <div className="modal__row">
        <label>Latitude <input name="lat" type="number" step="any" defaultValue={lat.toFixed(6)} required /></label>
        <label>Longitude <input name="lon" type="number" step="any" defaultValue={lon.toFixed(6)} required /></label>
      </div>
      <button type="submit" className="modal__submit" disabled={mut.isPending}>
        {mut.isPending ? 'Création…' : 'Créer'}
      </button>
      {mut.isError && <p className="modal__error">Erreur : {String(mut.error)}</p>}
    </form>
  );
}

interface LigneFormProps {
  lat: number;
  lon: number;
  fromLat?: number;
  fromLon?: number;
  fromId?: string;
  onDone: () => void;
}

function LigneHtbForm({ lat, lon, fromLat, fromLon, fromId, onDone }: LigneFormProps) {
  const queryClient = useQueryClient();
  const mut = useMutation({
    mutationFn: (body: Parameters<typeof api.creerLigneHta>[0]) =>
      api.creerLigneHta({ ...body, tension_kv: body.tension_kv ?? 63 }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.htaGeometrie });
      queryClient.invalidateQueries({ queryKey: queryKeys.network });
      onDone();
    },
  });

  const handleSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      mut.mutate({
        id: fd.get('id') as string,
        depart_id: fd.get('depart_id') as string,
        origine: fd.get('origine') as string,
        extremite: fd.get('extremite') as string,
        longueur_km: Number(fd.get('longueur_km')),
        section_mm2: Number(fd.get('section_mm2')),
        materiau: fd.get('materiau') as string,
        aerien: Number(fd.get('aerien')),
        tension_kv: Number(fd.get('tension_kv')) || 63,
        capacite_mva: Number(fd.get('capacite_mva')),
        extremite_lat: Number(fd.get('extremite_lat')) || null,
        extremite_lon: Number(fd.get('extremite_lon')) || null,
      });
    },
    [mut],
  );

  return (
    <form className="modal__form" onSubmit={handleSubmit}>
      <label>ID <input name="id" placeholder="LHTB-001" required /></label>
      <div className="modal__row">
        <label>Poste A (origine) <input name="origine" placeholder="Poste01" defaultValue={fromId ?? ''} required /></label>
        <label>Poste B (extrémité) <input name="extremite" placeholder="Poste02" required /></label>
      </div>
      <label>Départ <input name="depart_id" placeholder="DEP-..." required /></label>
      <label>Tension (kV) <input name="tension_kv" type="number" step="any" defaultValue={63} /></label>
      <div className="modal__row">
        <label>Longueur (km) <input name="longueur_km" type="number" step="any" required /></label>
        <label>Capacité (MVA) <input name="capacite_mva" type="number" step="any" required /></label>
      </div>
      <div className="modal__row">
        <label>Section (mm²) <input name="section_mm2" type="number" step="any" required /></label>
        <label>Matériau
          <select name="materiau" required>
            <option value="aluminium">Aluminium</option>
            <option value="cuivre">Cuivre</option>
          </select>
        </label>
      </div>
      <label>Type
        <select name="aerien">
          <option value="1">Aérien</option>
          <option value="0">Souterrain</option>
        </select>
      </label>
      <div className="modal__row">
        <label>Lat. extrémité <input name="extremite_lat" type="number" step="any" defaultValue={lat.toFixed(6)} /></label>
        <label>Lon. extrémité <input name="extremite_lon" type="number" step="any" defaultValue={lon.toFixed(6)} /></label>
      </div>
      <button type="submit" className="modal__submit" disabled={mut.isPending}>
        {mut.isPending ? 'Création…' : 'Créer'}
      </button>
      {mut.isError && <p className="modal__error">Erreur : {String(mut.error)}</p>}
    </form>
  );
}

function LigneForm({ lat, lon, fromLat, fromLon, fromId, onDone }: LigneFormProps) {
  const queryClient = useQueryClient();
  const mut = useMutation({
    mutationFn: (body: Parameters<typeof api.creerLigneHta>[0]) => api.creerLigneHta(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.htaGeometrie });
      onDone();
    },
  });

  const handleSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      mut.mutate({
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
    [mut],
  );

  return (
    <form className="modal__form" onSubmit={handleSubmit}>
      <label>ID <input name="id" placeholder="LHTA-999001" required /></label>
      <label>Départ <input name="depart_id" placeholder="DEP-..." required /></label>
      <div className="modal__row">
        <label>Origine <input name="origine" placeholder="Noeud origine" defaultValue={fromId ?? ''} required /></label>
        <label>Extrémité <input name="extremite" placeholder="Noeud extrémité" required /></label>
      </div>
      <label>Longueur (km) <input name="longueur_km" type="number" step="any" required /></label>
      <div className="modal__row">
        <label>Section (mm²) <input name="section_mm2" type="number" step="any" required /></label>
        <label>Capacité (MVA) <input name="capacite_mva" type="number" step="any" required /></label>
      </div>
      <div className="modal__row">
        <label>Matériau
          <select name="materiau" required>
            <option value="aluminium">Aluminium</option>
            <option value="cuivre">Cuivre</option>
          </select>
        </label>
        <label>Type
          <select name="aerien">
            <option value="1">Aérien</option>
            <option value="0">Souterrain</option>
          </select>
        </label>
      </div>
      <label>Tension (kV) <input name="tension_kv" type="number" step="any" defaultValue={20} /></label>
      <div className="modal__row">
        <label>Lat. extrémité <input name="extremite_lat" type="number" step="any" defaultValue={lat.toFixed(6)} /></label>
        <label>Lon. extrémité <input name="extremite_lon" type="number" step="any" defaultValue={lon.toFixed(6)} /></label>
      </div>
      <button type="submit" className="modal__submit" disabled={mut.isPending}>
        {mut.isPending ? 'Création…' : 'Créer'}
      </button>
      {mut.isError && <p className="modal__error">Erreur : {String(mut.error)}</p>}
    </form>
  );
}
