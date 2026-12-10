"""Construction et envoi du mail d'alerte (SMTP, bibliothèque standard).

En démo, le serveur SMTP est Mailpit (aucun compte, boîte de réception web sur le port 8025).
Si le serveur est injoignable, le mail est écrit dans un fichier ``.eml`` : l'alerte n'est
jamais perdue et la démo ne plante pas.
Identifiants éventuels : variables d'environnement ``SMTP_USER`` et ``SMTP_PASSWORD``.
"""

from __future__ import annotations

import os
import smtplib
from dataclasses import dataclass
from datetime import datetime
from email.message import EmailMessage
from html import escape
from pathlib import Path
from typing import Any

from ..core.surcharges import AlerteSurcharge

LIBELLES_TYPE = {
    "surcharge": "Surcharge en cours",
    "risque_n1_surcharge": "Risque N-1 : surcharge",
    "risque_n1_coupure": "Risque N-1 : perte d'alimentation",
}
COULEURS = {"critique": "#d62828", "vigilance": "#e8661c"}
AVERTISSEMENT = ("Prototype pédagogique : données anonymisées, paramètres de lignes fictifs. "
                 "Ne pas utiliser pour guider des manœuvres réelles.")


@dataclass(frozen=True)
class ResultatEnvoi:
    mode: str       # smtp | fichier | desactive
    detail: str


def construire_message(alertes: list[AlerteSurcharge], periode: tuple[datetime, datetime],
                       consignations: list[str], cfg_mail: dict[str, Any]) -> EmailMessage:
    """Mail texte + HTML récapitulant les alertes de la période analysée."""
    nb_crit = sum(a.niveau == "critique" for a in alertes)
    debut, fin = periode
    msg = EmailMessage()
    msg["Subject"] = (f"{cfg_mail.get('subject_prefix', '[HTB Corse]')} {len(alertes)} alerte(s) dont "
                      f"{nb_crit} critique(s) — {debut:%d/%m %Hh} → {fin:%d/%m %Hh}")
    msg["From"] = cfg_mail["sender"]
    msg["To"] = ", ".join(cfg_mail["recipients"])

    entete = [f"Période analysée : {debut:%d/%m/%Y %H:%M} → {fin:%d/%m/%Y %H:%M}",
              f"Consignations simulées : {', '.join(consignations) or 'aucune'}"]
    texte = [*entete, "", *(f"[{a.niveau.upper()}] {LIBELLES_TYPE[a.type]} — {a.message}" for a in alertes),
             "", AVERTISSEMENT]
    msg.set_content("\n".join(texte))

    lignes_html = "".join(
        f"<tr><td style='color:{COULEURS[a.niveau]};font-weight:bold'>{a.niveau}</td>"
        f"<td>{escape(LIBELLES_TYPE[a.type])}</td><td>{escape(a.message)}</td></tr>" for a in alertes)
    msg.add_alternative(
        "<html><body style='font-family:sans-serif'>"
        f"<h2>Alertes réseau HTB Corse</h2><p>{'<br>'.join(escape(x) for x in entete)}</p>"
        "<table border='1' cellpadding='6' style='border-collapse:collapse'>"
        f"<tr><th>Niveau</th><th>Type</th><th>Description</th></tr>{lignes_html}</table>"
        f"<p style='color:#777;font-size:small'>{escape(AVERTISSEMENT)}</p></body></html>",
        subtype="html")
    return msg


def envoyer(msg: EmailMessage, cfg_mail: dict[str, Any], dossier_repli: Path) -> ResultatEnvoi:
    """Envoie en SMTP ; si le serveur est injoignable, écrit le mail dans ``dossier_repli``."""
    if not cfg_mail.get("enabled", True):
        return ResultatEnvoi("desactive", "envoi de mail désactivé dans la configuration")
    hote, port = cfg_mail.get("smtp_host", "localhost"), int(cfg_mail.get("smtp_port", 1025))
    try:
        with smtplib.SMTP(hote, port, timeout=5) as smtp:
            if cfg_mail.get("use_starttls"):
                smtp.starttls()
            user, password = os.environ.get("SMTP_USER"), os.environ.get("SMTP_PASSWORD")
            if user and password:
                smtp.login(user, password)
            smtp.send_message(msg)
        return ResultatEnvoi("smtp", f"envoyé via {hote}:{port} à {', '.join(cfg_mail['recipients'])}")
    except (OSError, smtplib.SMTPException) as exc:
        dossier_repli.mkdir(parents=True, exist_ok=True)
        fichier = dossier_repli / f"alerte_{datetime.now():%Y%m%d_%H%M%S_%f}.eml"
        fichier.write_bytes(bytes(msg))
        return ResultatEnvoi("fichier", f"serveur SMTP injoignable ({exc}) : mail écrit dans {fichier}")
