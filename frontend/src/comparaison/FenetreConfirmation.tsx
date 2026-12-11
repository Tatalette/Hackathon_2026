/**
 * Confirmation d'une suppression ou d'une réinitialisation des états, avec la case « Ne plus me
 * demander aujourd'hui » (le choix ne vaut que pour le jour où il est fait).
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  titre: string;
  message: string;
  /** Libellé du bouton de confirmation. */
  action: string;
  onConfirmer: (nePlusDemander: boolean) => void;
  onAnnuler: () => void;
}

export function FenetreConfirmation({ titre, message, action, onConfirmer, onAnnuler }: Props) {
  const [nePlusDemander, setNePlusDemander] = useState(false);
  return createPortal(
    <div className="modal-overlay" onClick={onAnnuler}>
      <div
        className="modal fenetre-confirmation"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirmation-titre"
        aria-describedby="confirmation-message"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onAnnuler()}
      >
        <div className="modal__header">
          <h3 id="confirmation-titre" className="modal__title">
            {titre}
          </h3>
          <button type="button" className="modal__close" aria-label="Fermer" onClick={onAnnuler}>
            ✕
          </button>
        </div>
        <p id="confirmation-message" className="fenetre-confirmation__message">
          {message}
        </p>
        <label className="fenetre-confirmation__case">
          <input
            type="checkbox"
            checked={nePlusDemander}
            onChange={(e) => setNePlusDemander(e.target.checked)}
          />
          Ne plus me demander aujourd'hui
        </label>
        <div className="fenetre-confirmation__boutons">
          <button type="button" className="fenetre-confirmation__annuler" onClick={onAnnuler}>
            Annuler
          </button>
          <button
            type="button"
            className="modal__submit fenetre-confirmation__valider"
            // Le focus va sur l'action : Entrée confirme, Échap annule.
            autoFocus
            onClick={() => onConfirmer(nePlusDemander)}
          >
            {action}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
