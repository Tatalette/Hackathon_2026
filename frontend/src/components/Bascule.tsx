interface BasculeProps {
  /** Nom de l'interrupteur lu par les lecteurs d'écran (« Maquette 3D »). */
  label: string;
  /** Libellés des deux positions : à gauche (éteint), à droite (allumé). */
  gauche: string;
  droite: string;
  actif: boolean;
  onChange: (actif: boolean) => void;
  disabled?: boolean;
}

/** Interrupteur à deux positions : un clic passe de l'une à l'autre. */
export function Bascule({ label, gauche, droite, actif, onChange, disabled }: BasculeProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={actif}
      aria-label={label}
      className="bascule"
      disabled={disabled}
      onClick={() => onChange(!actif)}
    >
      <span className={actif ? 'bascule__cote' : 'bascule__cote is-actif'}>{gauche}</span>
      <span className="bascule__piste" aria-hidden="true">
        <span className="bascule__curseur" />
      </span>
      <span className={actif ? 'bascule__cote is-actif' : 'bascule__cote'}>{droite}</span>
    </button>
  );
}
