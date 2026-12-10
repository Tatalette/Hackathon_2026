"""Importe les communes de Corse (nom, code INSEE, population, coordonnées) dans la base principale.

Source : https://geo.api.gouv.fr (Etalab, Licence Ouverte 2.0, sans clé). Seuls les codes de
département configurés (``communes.departements``) sont envoyés au service.

Usage :
    uv run python scripts/import_communes.py                          # télécharge puis importe
    uv run python scripts/import_communes.py --sauver data/communes.json   # garde aussi la réponse brute
    uv run python scripts/import_communes.py --fichier data/communes.json  # import hors ligne
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx  # noqa: E402

from backend.config import chemin, get_config  # noqa: E402
from backend.data.communes import ClientGeoApi, convertir, enregistrer, lire_fichier  # noqa: E402
from backend.data.db import appliquer_migrations, connecter  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--fichier", type=Path, help="réponse brute déjà téléchargée (JSON)")
    source.add_argument("--sauver", type=Path, help="enregistre aussi la réponse brute dans ce fichier")
    args = parser.parse_args()
    cfg = get_config()

    if args.fichier:
        brut = lire_fichier(args.fichier)
    else:
        try:
            brut = ClientGeoApi(cfg["communes"]).brut()
        except httpx.HTTPError as e:
            print(f"API injoignable ({e}). Relancer plus tard, ou importer un fichier avec --fichier.")
            return 1
        if args.sauver:
            args.sauver.parent.mkdir(parents=True, exist_ok=True)
            args.sauver.write_text(json.dumps(brut, ensure_ascii=False, indent=1), encoding="utf-8")

    communes, ignorees = convertir(brut)
    base = chemin(cfg["paths"]["database"])
    with connecter(base) as cx:
        appliquer_migrations(cx)
        n = enregistrer(cx, communes)
    par_dep: dict[str, int] = {}
    for c in communes:
        par_dep[c.departement] = par_dep.get(c.departement, 0) + 1
    print(f"Base : {base}")
    print(f"Communes importées : {n} ({', '.join(f'{d} : {k}' for d, k in sorted(par_dep.items()))})"
          + (f" ; {ignorees} ignorée(s), sans position" if ignorees else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
