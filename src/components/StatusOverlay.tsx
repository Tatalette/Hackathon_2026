interface StatusOverlayProps {
  kind: 'loading' | 'error';
  message: string;
  onRetry?: () => void;
}

/** Message centré sur la carte : chargement en cours ou erreur (backend indisponible, etc.). */
export function StatusOverlay({ kind, message, onRetry }: StatusOverlayProps) {
  return (
    <div
      className={`status-overlay status-overlay--${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <p>{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Réessayer
        </button>
      )}
    </div>
  );
}
