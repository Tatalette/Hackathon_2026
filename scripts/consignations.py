"""Gère les consignations saisies à la main (table consignation_manuelle).

Elles s'ajoutent aux indisponibilités de l'Excel et ne sont jamais effacées par un réimport.

Exemples :
    uv run python scripts/consignations.py lister
    uv run python scripts/consignations.py ajouter --ligne Poste21-Poste44 \\
        --debut 2027-03-10T08:00 --fin 2027-03-12T17:00 --motif "Élagage" --auteur Laetitia
    uv run python scripts/consignations.py ajouter --jeu-de-barres Poste25 \\
        --debut 2027-04-01T08:00 --fin 2027-04-01T18:00
    uv run python scripts/consignations.py supprimer 3
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.data.db import appliquer_migrations, connecter  # noqa: E402

TYPES = {"ligne": "ligne", "disjoncteur_ligne": "ligne", "jeu_de_barres": "poste", "disjoncteur_transfo": "poste"}


def date_iso(texte: str) -> str:
    try:
        return datetime.fromisoformat(texte).replace(minute=0, second=0).strftime("%Y-%m-%dT%H:%M:%S")
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"date invalide : {texte} (format 2027-03-10T08:00)") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sous = parser.add_subparsers(dest="action", required=True)
    sous.add_parser("lister", help="afficher les consignations manuelles")
    aj = sous.add_parser("ajouter", help="ajouter une consignation")
    cible = aj.add_mutually_exclusive_group(required=True)
    for t in TYPES:
        cible.add_argument(f"--{t.replace('_', '-')}", dest=t, metavar="ID")
    aj.add_argument("--debut", type=date_iso, required=True)
    aj.add_argument("--fin", type=date_iso, required=True)
    aj.add_argument("--motif", default="")
    aj.add_argument("--auteur", default="")
    sup = sous.add_parser("supprimer", help="supprimer une consignation par son numéro")
    sup.add_argument("id", type=int)
    args = parser.parse_args()

    with connecter(chemin(get_config()["paths"]["database"])) as cx:
        appliquer_migrations(cx)
        if args.action == "lister":
            lignes = cx.execute("SELECT * FROM consignation_manuelle ORDER BY debut").fetchall()
            if not lignes:
                print("Aucune consignation manuelle.")
            for r in lignes:
                print(f"#{r['id']:<3} {r['element_type']:<20} {r['element_id']:<22} {r['debut']} -> {r['fin']}  "
                      f"{r['motif']} ({r['auteur'] or '?'})")
        elif args.action == "ajouter":
            type_, ident = next((t, getattr(args, t)) for t in TYPES if getattr(args, t))
            table = TYPES[type_]
            if not cx.execute(f"SELECT 1 FROM {table} WHERE id = ?", (ident,)).fetchone():  # noqa: S608
                print(f"Erreur : {table} inconnu(e) : {ident}")
                return 1
            if args.debut > args.fin:
                print("Erreur : la date de début est postérieure à la date de fin.")
                return 1
            cur = cx.execute("INSERT INTO consignation_manuelle(element_type, element_id, debut, fin, motif, auteur) "
                             "VALUES (?,?,?,?,?,?)", (type_, ident, args.debut, args.fin, args.motif, args.auteur))
            print(f"Consignation #{cur.lastrowid} ajoutée : {type_} {ident} du {args.debut} au {args.fin}")
        else:
            n = cx.execute("DELETE FROM consignation_manuelle WHERE id = ?", (args.id,)).rowcount
            print(f"Consignation #{args.id} supprimée." if n else f"Aucune consignation #{args.id}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
