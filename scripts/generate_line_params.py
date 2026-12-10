"""Génère des paramètres électriques FICTIFS pour chaque ligne : réactance et capacité.

Les données EDF ne donnent ni l'impédance ni la limite thermique des lignes. Pour calculer la
redistribution des transits, on fabrique des valeurs plausibles et reproductibles :

- réactance : longueur à vol d'oiseau entre les postes × facteur de détour × 0,4 Ω/km (ordre de
  grandeur d'une ligne aérienne 90 kV), convertie en p.u. (base 100 MVA, 90 kV) ;
- capacité : le réseau réel est dimensionné pour tenir la perte de n'importe quelle ligne quand
  toutes les autres sont en service (règle du N-1). Capacité = transit maximal de la ligne sur
  l'année, à la pointe du soir, réseau complet ET après chaque perte simple, × une marge tirée
  au hasard entre 5 % et 30 %, arrondie au multiple de 5 MW supérieur (minimum 30 MW). Le réseau
  complet est donc « N-1 sûr » : les alertes ne viennent que du cumul d'une indisponibilité et
  d'une perte supplémentaire.

Prérequis : base importée (scripts/init_db.py puis scripts/import_data.py).
Le tirage est fixé par ``--seed`` : deux exécutions donnent le même fichier.

Usage :
    uv run python scripts/generate_line_params.py [--seed 2026] [--out config/lignes_parametres_fictifs.csv]
"""

from __future__ import annotations

import argparse
import math
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from backend.config import chemin, get_config  # noqa: E402
from backend.core.flux_dc import S_BASE_MVA, LigneElectrique, calcul_flux  # noqa: E402
from backend.data.db import connecter  # noqa: E402
from backend.data.repository import Repository  # noqa: E402

OHM_PAR_KM = 0.4
FACTEUR_DETOUR = 1.2
MARGE = (1.05, 1.30)
CAPACITE_MIN_MW = 30


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance orthodromique (formule de haversine)."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def main() -> int:
    cfg = get_config()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seed", type=int, default=2026)
    parser.add_argument("--out", type=Path, default=chemin(cfg["paths"]["line_params"]))
    args = parser.parse_args()

    repo = Repository(connecter(chemin(cfg["paths"]["database"]), lecture_seule=True))
    reseau = repo.reseau
    z_base = cfg["network"]["tension_kv"] ** 2 / S_BASE_MVA

    lignes, longueurs = [], {}
    for lg in reseau.lignes.values():
        a, b = reseau.postes[lg.poste_a], reseau.postes[lg.poste_b]
        if None in (a.lat, a.lon, b.lat, b.lon):
            print(f"Coordonnées manquantes pour {lg.id} : déclarer l'alias ou network.fallback_coordinates.")
            return 2
        km = distance_km(a.lat, a.lon, b.lat, b.lon) * FACTEUR_DETOUR
        longueurs[lg.id] = km
        # Capacité provisoire infinie : on ne cherche ici que les transits.
        lignes.append(LigneElectrique(lg.id, lg.poste_a, lg.poste_b, max(km, 1.0) * OHM_PAR_KM / z_base, math.inf))
    ids = [lg.id for lg in lignes]
    postes = list(reseau.postes)
    sources = {s: float((cfg.get("flux") or {}).get("source_shares", {}).get(s, 1.0))
               for s in cfg["network"]["source_stations"]}

    secours = repo.donnees_secours(cfg["secours"]["seasons"])
    pire_n = pd.Series(0.0, index=ids)
    pire = pd.Series(0.0, index=ids)
    for semaine in range(1, 53):  # pointe du soir de chaque semaine (facteur horaire maximal = 1)
        date = datetime.fromisocalendar(2027, semaine, 1)
        charges = {p: c for p in postes if (c := secours.conso_semaine(p, date)) is not None}
        res = calcul_flux(postes, lignes, ids, charges, sources)
        pire_n = np.maximum(pire_n, pd.Series(res.flux_mw).abs())
        pire = np.maximum(pire, pire_n)
        for perdue in ids:  # pertes simples sur le réseau complet
            res = calcul_flux(postes, lignes, [x for x in ids if x != perdue], charges, sources)
            pire = np.maximum(pire, pd.Series(res.flux_mw).abs())

    marge = np.random.default_rng(args.seed).uniform(*MARGE, size=len(ids))
    capacite = np.maximum(np.ceil(pire.values * marge / 5) * 5, CAPACITE_MIN_MW)
    df = pd.DataFrame({
        "ligne_id": ids,
        "longueur_km": [round(longueurs[i], 1) for i in ids],
        "reactance_pu": [round(lg.reactance_pu, 5) for lg in lignes],
        "capacite_mw": capacite.astype(int),
        "transit_max_n_mw": pire_n.round(1).values,
        "transit_max_n1_mw": pire.round(1).values,
    })
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as f:
        f.write(f"# Paramètres FICTIFS générés par scripts/generate_line_params.py (seed={args.seed}).\n")
        f.write("# Ne reflètent pas les caractéristiques réelles des ouvrages.\n")
        df.to_csv(f, index=False)
    print(f"{len(df)} lignes écrites dans {args.out}")
    print(df.describe().loc[["min", "50%", "max"]].round(1).to_string())
    return 0


if __name__ == "__main__":
    sys.exit(main())
