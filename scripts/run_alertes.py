"""Analyse les risques de surcharge et de coupure sur une période, et envoie les alertes par mail.

Exemples :
    # 48 h à partir du 1er mars 2027 8 h, affichage seul
    uv run python scripts/run_alertes.py --debut 2027-03-01T08:00 --horizon 48

    # avec une consignation simulée, et envoi par mail des nouvelles alertes
    uv run python scripts/run_alertes.py --debut 2027-06-15T08:00 --consigne ligne:Poste24-Poste34 --mail

    # consignation d'un jeu de barres 90 kV
    uv run python scripts/run_alertes.py --debut 2027-06-15T08:00 --consigne jeu_de_barres:Poste25

Lancé par cron (ex. toutes les heures sur les 48 h suivantes), seules les alertes jamais envoyées
partent par mail ; ``--forcer`` renvoie tout.
Code retour : 0 sans alerte critique, 1 avec au moins une alerte critique, 2 en cas d'erreur.
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.app.errors import ErreurApi  # noqa: E402
from backend.app.services.reseau import ServiceReseau  # noqa: E402
from backend.app.services.surcharges import ServiceSurcharges  # noqa: E402
from backend.config import chemin, get_config  # noqa: E402
from backend.core.models import Element, TypeElement  # noqa: E402
from backend.data.db import connecter  # noqa: E402
from backend.data.repository import Repository  # noqa: E402


def element(texte: str) -> Element:
    """``type:id`` (ex. ``jeu_de_barres:Poste25``) ou simplement un id de ligne."""
    type_, _, ident = texte.rpartition(":")
    try:
        return Element(TypeElement(type_ or "ligne"), ident)
    except ValueError as exc:
        types = ", ".join(t.value for t in TypeElement)
        raise argparse.ArgumentTypeError(f"type inconnu dans {texte!r} (types : {types})") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--debut", type=datetime.fromisoformat, required=True, help="ex. 2027-03-01T08:00")
    parser.add_argument("--horizon", type=int, default=None, help="durée analysée en heures")
    parser.add_argument("--consigne", type=element, action="append", default=[], metavar="[TYPE:]ID",
                        help="ouvrage à consigner en plus des données (répétable)")
    parser.add_argument("--mail", action="store_true", help="envoyer les nouvelles alertes par mail")
    parser.add_argument("--forcer", action="store_true", help="renvoyer aussi les alertes déjà envoyées")
    args = parser.parse_args()

    cfg = get_config()
    repo = Repository(connecter(chemin(cfg["paths"]["database"]), lecture_seule=True))
    service = ServiceSurcharges(ServiceReseau(repo, cfg), cfg)
    try:
        r = service.executer(args.debut, args.horizon, args.consigne, args.mail, args.forcer)
    except ErreurApi as exc:
        print(f"Erreur : {exc.message}", file=sys.stderr)
        return 2

    print(f"Période : {r.debut:%d/%m/%Y %H:%M} → {r.fin:%d/%m/%Y %H:%M} ({r.nb_instants} instants)")
    print(f"Consignations simulées : {', '.join(f'{e.type.value}:{e.id}' for e in r.consignations) or 'aucune'}")
    print(f"{len(r.alertes)} alerte(s), dont {len(r.nouvelles)} nouvelle(s)\n")
    for a in r.alertes:
        print(f"  [{a.niveau.upper():9}] {a.message}")
    if r.envoi:
        print(f"\nMail : {r.envoi.detail}")
    elif args.mail:
        print("\nMail : aucune nouvelle alerte, rien à envoyer.")
    return 1 if any(a.niveau == "critique" for a in r.alertes) else 0


if __name__ == "__main__":
    sys.exit(main())
