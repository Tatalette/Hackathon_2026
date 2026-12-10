import { useCallback, useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queries';
import { api } from '../api/endpoints';
import { useUiStore, type CreationType } from '../store/uiStore';

export function MapContextMenu() {
  const menu = useUiStore((s) => s.contextMenu);
  const close = useUiStore((s) => s.closeContextMenu);
  const openCreation = useUiStore((s) => s.openCreationModal);
  const startLine = useUiStore((s) => s.startLineDrawing);
  const lineDrawing = useUiStore((s) => s.lineDrawing);
  const ref = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!menu) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', esc);
    };
  }, [menu, close]);

  const deleteMut = useMutation({
    mutationFn: async ({ layerId, id }: { layerId: string; id: string }) => {
      if (layerId === 'groupes-electrogenes') return api.supprimerGroupeElectrogene(id);
      if (layerId === 'lignes-hta') return api.supprimerLigneHta(id);
      if (layerId === 'postes') return api.supprimerPosteHta(id);
      return null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.groupesElectrogenes });
      queryClient.invalidateQueries({ queryKey: queryKeys.htaGeometrie });
      queryClient.invalidateQueries({ queryKey: queryKeys.network });
      close();
    },
  });

  const handleCreate = useCallback(
    (type: CreationType) => {
      if (!menu) return;
      openCreation({ type, lat: menu.lat, lon: menu.lon });
    },
    [menu, openCreation],
  );

  const handleDelete = useCallback(() => {
    if (!menu?.target) return;
    deleteMut.mutate({ layerId: menu.target.layerId, id: menu.target.id });
  }, [menu, deleteMut]);

  const handleStartLine = useCallback(
    (type: 'htb' | 'hta') => {
      if (!menu) return;
      const id = menu.target?.id ?? '';
      startLine({ type, fromLat: menu.lat, fromLon: menu.lon, fromId: id });
    },
    [menu, startLine],
  );

  const handleCompleteLine = useCallback(() => {
    if (!menu || !lineDrawing) return;
    const modalType: CreationType = lineDrawing.type === 'htb' ? 'ligneHtb' : 'ligneHta';
    openCreation({
      type: modalType,
      lat: menu.lat,
      lon: menu.lon,
      fromLat: lineDrawing.fromLat,
      fromLon: lineDrawing.fromLon,
      fromId: lineDrawing.fromId,
    });
  }, [menu, lineDrawing, openCreation]);

  if (!menu) return null;

  const target = menu.target;
  const targetLabel = target
    ? target.layerId === 'groupes-electrogenes'
      ? 'Supprimer ce groupe'
      : target.layerId === 'lignes-hta'
        ? 'Supprimer cette ligne HTA'
        : target.layerId === 'lignes'
          ? 'Supprimer cette ligne HTB'
          : target.layerId === 'postes'
            ? 'Supprimer ce poste'
            : null
    : null;

  const isPosteOrGroupe = target && (target.layerId === 'postes' || target.layerId === 'groupes-electrogenes');

  const style: React.CSSProperties = {
    position: 'fixed',
    left: Math.min(menu.screenX, window.innerWidth - 240),
    top: Math.min(menu.screenY, window.innerHeight - 280),
    zIndex: 100,
  };

  // En mode tracé de ligne : menu simplifié pour terminer la ligne ici
  if (lineDrawing) {
    return (
      <div ref={ref} className="ctx-menu" style={style}>
        <div className="ctx-menu__coords">
          {menu.lat.toFixed(5)}, {menu.lon.toFixed(5)}
        </div>
        <button className="ctx-menu__item ctx-menu__item--accent" onClick={handleCompleteLine}>
          Terminer la ligne {lineDrawing.type.toUpperCase()} ici
        </button>
      </div>
    );
  }

  return (
    <div ref={ref} className="ctx-menu" style={style}>
      <div className="ctx-menu__coords">
        {menu.lat.toFixed(5)}, {menu.lon.toFixed(5)}
      </div>
      {target && targetLabel && (
        <>
          <button
            className="ctx-menu__item ctx-menu__item--danger"
            onClick={handleDelete}
            disabled={deleteMut.isPending}
          >
            {deleteMut.isPending ? 'Suppression…' : targetLabel}
          </button>
          <div className="ctx-menu__sep" />
        </>
      )}
      {isPosteOrGroupe && (
        <>
          <button className="ctx-menu__item" onClick={() => handleStartLine('htb')}>
            Tracer une ligne HTB depuis ici
          </button>
          <button className="ctx-menu__item" onClick={() => handleStartLine('hta')}>
            Tracer une ligne HTA depuis ici
          </button>
          <div className="ctx-menu__sep" />
        </>
      )}
      <button className="ctx-menu__item" onClick={() => handleCreate('groupe')}>
        + Groupe électrogène ici
      </button>
      <button className="ctx-menu__item" onClick={() => handleCreate('poste')}>
        + Poste ici
      </button>
      <button className="ctx-menu__item" onClick={() => handleStartLine('htb')}>
        + Ligne HTB (tracer)
      </button>
      <button className="ctx-menu__item" onClick={() => handleStartLine('hta')}>
        + Ligne HTA (tracer)
      </button>
    </div>
  );
}
