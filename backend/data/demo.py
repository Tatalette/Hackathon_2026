"""Fabrication d'un jeu de démonstration anonymisé, publiable dans le dépôt.

À partir du fichier de référence, on produit un Excel de MÊME STRUCTURE (même feuilles, mêmes
colonnes) que l'import sait lire :
* les alias de la configuration locale sont appliqués (H2) ;
* tout nom d'extrémité qui n'a pas la forme ``PosteNN`` est remplacé par un identifiant neutre ;
* les coordonnées des postes sont décalées aléatoirement (graine fixe : résultat reproductible) ;
* les textes de contraintes sont remplacés par des textes génériques.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..core.topology import LINE_RE

ANONYME = re.compile(r"^Poste\d+$")


def table_renommage(noms_lignes: list[str], postes: list[str], alias: dict[str, str]) -> dict[str, str]:
    """Extrémité d'origine -> identifiant publiable (alias, sinon PosteNN libre)."""
    extremites = set()
    for nom in noms_lignes:
        m = LINE_RE.match(nom)
        if m:
            extremites |= {m["a"], m["b"]}
    numeros = [int(p[5:]) for p in [*postes, *alias.values()] if ANONYME.match(p)]
    prochain = max(numeros, default=0) + 1
    renommage = {}
    for nom in sorted(extremites | set(postes)):
        if nom in alias:
            renommage[nom] = alias[nom]
        elif not ANONYME.match(nom):
            renommage[nom] = f"Poste{prochain}"
            prochain += 1
    return renommage


def renommer_ligne(nom: str, renommage: dict[str, str]) -> str:
    m = LINE_RE.match(nom)
    if not m:
        return nom
    a, b = renommage.get(m["a"], m["a"]), renommage.get(m["b"], m["b"])
    return f"{a}-{b}" + (f"_{m['circuit']}" if m["circuit"] else "")


def anonymiser(feuilles: dict[str, pd.DataFrame], cfg: dict[str, Any], decalage_deg: float = 0.02,
               graine: int = 2026) -> tuple[dict[str, pd.DataFrame], dict[str, str]]:
    """Renvoie (feuilles anonymisées, table de renommage). Les DataFrames d'entrée ne sont pas modifiés."""
    f, c = cfg["excel"]["sheets"], cfg["excel"]["columns"]
    alias = (cfg.get("data_corrections") or {}).get("station_aliases") or {}
    sortie = {nom: df.copy() for nom, df in feuilles.items()}

    noms_lignes = sortie[f["lignes"]][c["ligne_id"]].astype(str).tolist()
    postes = sortie[f["postes"]]
    renommage = table_renommage(noms_lignes, postes[c["poste_id"]].astype(str).tolist(), alias)
    ren = lambda n: renommer_ligne(str(n), renommage)  # noqa: E731

    # Noms de lignes : feuille lignes, en-têtes des séries horaires, événements, contraintes
    sortie[f["lignes"]][c["ligne_id"]] = [ren(n) for n in noms_lignes]
    for cle in ("dispo_histo", "dispo_prev", "transits"):
        sortie[f[cle]] = sortie[f[cle]].rename(columns={col: ren(col) for col in sortie[f[cle]].columns
                                                       if col != c["timestamp"]})
    sortie[f["evenements"]][c["evenement_ligne"]] = sortie[f["evenements"]][c["evenement_ligne"]].map(ren)
    ct = sortie[f["contraintes"]]
    ct[c["contrainte_ligne"]] = ct[c["contrainte_ligne"]].map(ren)
    ct[c["contrainte_texte"]] = [f"Contrainte fictive n°{n} liée à la consignation de {lg}"
                                 for lg, n in zip(ct[c["contrainte_ligne"]], ct[c["contrainte_numero"]], strict=True)]

    # Postes : renommage, ajout des extrémités sans coordonnées (près d'un voisin), décalage aléatoire
    postes[c["poste_id"]] = postes[c["poste_id"]].astype(str).map(lambda p: renommage.get(p, p))
    connus = set(postes[c["poste_id"]])
    for ligne in sortie[f["lignes"]][c["ligne_id"]]:
        m = LINE_RE.match(ligne)
        for p, voisin in ((m["a"], m["b"]), (m["b"], m["a"])):
            if p not in connus and voisin in connus:
                v = postes[postes[c["poste_id"]] == voisin].iloc[0]
                postes.loc[len(postes)] = {c["poste_id"]: p, c["lat"]: v[c["lat"]] - 0.15, c["lon"]: v[c["lon"]] + 0.05}
                connus.add(p)
    rng = np.random.default_rng(graine)
    postes[c["lat"]] = (postes[c["lat"]] + rng.uniform(-decalage_deg, decalage_deg, len(postes))).round(4)
    postes[c["lon"]] = (postes[c["lon"]] + rng.uniform(-decalage_deg, decalage_deg, len(postes))).round(4)

    # Matrice des consommations : les noms de postes sont sur une ligne de données
    mat = sortie[f["conso"]]
    ligne_noms = cfg["excel"]["conso_matrix"]["row_postes"]
    mat.iloc[ligne_noms] = mat.iloc[ligne_noms].map(lambda v: renommage.get(v, v) if isinstance(v, str) else v)
    return sortie, renommage


def noms_non_anonymes(feuilles: dict[str, pd.DataFrame], cfg: dict[str, Any]) -> set[str]:
    """Contrôle final : extrémités ou postes qui n'ont pas la forme PosteNN (doit être vide)."""
    f, c = cfg["excel"]["sheets"], cfg["excel"]["columns"]
    suspects = {p for p in feuilles[f["postes"]][c["poste_id"]].astype(str) if not ANONYME.match(p)}
    for nom in feuilles[f["lignes"]][c["ligne_id"]].astype(str):
        m = LINE_RE.match(nom)
        suspects |= {x for x in (m["a"], m["b"]) if not ANONYME.match(x)} if m else {nom}
    return suspects


def lire_feuilles(fichier: Path, cfg: dict[str, Any]) -> dict[str, pd.DataFrame]:
    f = cfg["excel"]["sheets"]
    xls = pd.ExcelFile(fichier)
    return {nom: pd.read_excel(xls, nom, header=None if cle == "conso" else 0) for cle, nom in f.items()}


def ecrire_feuilles(feuilles: dict[str, pd.DataFrame], fichier: Path, cfg: dict[str, Any]) -> None:
    fichier.parent.mkdir(parents=True, exist_ok=True)
    conso = cfg["excel"]["sheets"]["conso"]
    with pd.ExcelWriter(fichier, engine="openpyxl") as writer:
        for nom, df in feuilles.items():
            df.to_excel(writer, sheet_name=nom, index=False, header=nom != conso)
