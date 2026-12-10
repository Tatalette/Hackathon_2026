"""Export et import CSV des tables modifiables, avec validation avant écriture.

Principe : on exporte une table, on la corrige dans Excel / LibreOffice, on la réimporte.
L'import est refusé (rien n'est écrit) si une seule ligne est invalide.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd

SEPARATEUR = ";"  # compatible Excel en français
ENCODAGE = "utf-8-sig"  # BOM : Excel affiche correctement les accents
TYPES_ELEMENT = {"ligne", "disjoncteur_ligne", "jeu_de_barres", "disjoncteur_transfo"}


@dataclass
class RegleTable:
    """Description d'une table modifiable : colonnes, clé, validations."""

    colonnes: list[str]
    cle: list[str]
    obligatoires: list[str]
    numeriques: dict[str, tuple[float | None, float | None]] = field(default_factory=dict)  # col -> (min, max)
    references: dict[str, str] = field(default_factory=dict)  # col -> table référencée ('poste' / 'ligne')
    valeurs: dict[str, set[str]] = field(default_factory=dict)  # col -> valeurs autorisées
    verifs: list[Callable[[pd.DataFrame], list[str]]] = field(default_factory=list)


def _debut_avant_fin(df: pd.DataFrame) -> list[str]:
    erreurs = []
    for i, r in df.iterrows():
        try:
            d, f = pd.Timestamp(r["debut"]), pd.Timestamp(r["fin"])
        except (ValueError, TypeError):
            erreurs.append(f"ligne {i + 2} : date illisible ({r['debut']} / {r['fin']}), format 2027-03-10T08:00:00")
            continue
        if d > f:
            erreurs.append(f"ligne {i + 2} : debut postérieur à fin")
    return erreurs


def _element_existe(cx: sqlite3.Connection) -> Callable[[pd.DataFrame], list[str]]:
    def verif(df: pd.DataFrame) -> list[str]:
        postes = {r[0] for r in cx.execute("SELECT id FROM poste")}
        lignes = {r[0] for r in cx.execute("SELECT id FROM ligne")}
        erreurs = []
        for i, r in df.iterrows():
            connus = lignes if r["element_type"] in ("ligne", "disjoncteur_ligne") else postes
            if r["element_id"] not in connus:
                erreurs.append(f"ligne {i + 2} : {r['element_type']} inconnu : {r['element_id']}")
        return erreurs
    return verif


def regles(cx: sqlite3.Connection) -> dict[str, RegleTable]:
    return {
        "poste": RegleTable(
            colonnes=["id", "lat", "lon", "coord_approx", "is_source"], cle=["id"], obligatoires=["id"],
            numeriques={"lat": (-90, 90), "lon": (-180, 180), "coord_approx": (0, 1), "is_source": (0, 1)}),
        "contrainte": RegleTable(
            colonnes=["ligne_id", "numero", "texte"], cle=["ligne_id", "numero"],
            obligatoires=["ligne_id", "numero", "texte"], numeriques={"numero": (1, None)},
            references={"ligne_id": "ligne"}),
        "conso_semaine": RegleTable(
            colonnes=["poste_id", "semaine", "mw"], cle=["poste_id", "semaine"],
            obligatoires=["poste_id", "semaine", "mw"], numeriques={"semaine": (1, 53), "mw": (0, None)},
            references={"poste_id": "poste"}),
        "limite_reprise": RegleTable(
            colonnes=["poste_id", "saison", "mw"], cle=["poste_id", "saison"], obligatoires=["poste_id", "saison"],
            numeriques={"mw": (0, None)}, references={"poste_id": "poste"}, valeurs={"saison": {"hiver", "ete"}}),
        "evenement": RegleTable(
            colonnes=["id", "ligne_id", "debut", "fin", "duree_h", "coherent"], cle=["id"],
            obligatoires=["ligne_id", "debut", "fin", "duree_h"], numeriques={"duree_h": (0, None)},
            references={"ligne_id": "ligne"}, verifs=[_debut_avant_fin]),
        "consignation_manuelle": RegleTable(
            colonnes=["id", "element_type", "element_id", "debut", "fin", "motif", "auteur", "cree_le"], cle=["id"],
            obligatoires=["element_type", "element_id", "debut", "fin"],
            valeurs={"element_type": TYPES_ELEMENT}, verifs=[_debut_avant_fin, _element_existe(cx)]),
    }


#: Tables exportables en lecture seule (trop volumineuses ou dérivées de l'Excel)
TABLES_LECTURE = ("ligne",)


def exporter(cx: sqlite3.Connection, dossier: Path, tables: list[str] | None = None) -> list[Path]:
    dossier.mkdir(parents=True, exist_ok=True)
    fichiers = []
    for table in tables or [*regles(cx), *TABLES_LECTURE]:
        df = pd.read_sql_query(f"SELECT * FROM {table}", cx)  # noqa: S608 - nom de table de la liste interne
        fichier = dossier / f"{table}.csv"
        df.to_csv(fichier, sep=SEPARATEUR, index=False, encoding=ENCODAGE)
        fichiers.append(fichier)
    return fichiers


def valider(cx: sqlite3.Connection, table: str, df: pd.DataFrame) -> list[str]:
    """Liste des erreurs (vide si le fichier est valide)."""
    regle = regles(cx).get(table)
    if regle is None:
        return [f"Table non modifiable par CSV : {table}"]
    erreurs = []
    manquantes = [c for c in regle.obligatoires if c not in df.columns]
    if manquantes:
        return [f"Colonnes manquantes : {manquantes} (attendues : {regle.colonnes})"]
    inconnues = [c for c in df.columns if c not in regle.colonnes]
    if inconnues:
        erreurs.append(f"Colonnes inconnues : {inconnues} (attendues : {regle.colonnes})")
    for col in regle.obligatoires:
        for i in df.index[df[col].isna() | (df[col].astype(str).str.strip() == "")]:
            erreurs.append(f"ligne {i + 2} : {col} vide")
    for col, (mini, maxi) in regle.numeriques.items():
        if col not in df.columns:
            continue
        valeurs = pd.to_numeric(df[col].astype(str).str.replace(",", ".", regex=False), errors="coerce")
        for i in df.index[valeurs.isna() & df[col].notna() & (df[col].astype(str).str.strip() != "")]:
            erreurs.append(f"ligne {i + 2} : {col} n'est pas un nombre ({df.at[i, col]})")
        if mini is not None:
            for i in df.index[valeurs < mini]:
                erreurs.append(f"ligne {i + 2} : {col} = {valeurs[i]} < {mini}")
        if maxi is not None:
            for i in df.index[valeurs > maxi]:
                erreurs.append(f"ligne {i + 2} : {col} = {valeurs[i]} > {maxi}")
    for col, table_ref in regle.references.items():
        connus = {r[0] for r in cx.execute(f"SELECT id FROM {table_ref}")}  # noqa: S608
        for i in df.index[~df[col].isin(connus)]:
            erreurs.append(f"ligne {i + 2} : {col} inconnu dans {table_ref} : {df.at[i, col]}")
    for col, autorisees in regle.valeurs.items():
        for i in df.index[~df[col].isin(autorisees)]:
            erreurs.append(f"ligne {i + 2} : {col} = {df.at[i, col]} (valeurs possibles : {sorted(autorisees)})")
    cle_presente = [c for c in regle.cle if c in df.columns]
    if cle_presente == regle.cle:
        doublons = df[df.duplicated(regle.cle, keep=False) & df[regle.cle].notna().all(axis=1)]
        for i in doublons.index:
            erreurs.append(f"ligne {i + 2} : doublon sur la clé {regle.cle}")
    for verif in regle.verifs:
        erreurs += verif(df)
    return erreurs


def lire_csv(fichier: Path) -> pd.DataFrame:
    return pd.read_csv(fichier, sep=SEPARATEUR, encoding=ENCODAGE, dtype=str, keep_default_na=False).replace("", None)


def importer(cx: sqlite3.Connection, table: str, fichier: Path, simulation: bool = False) -> tuple[int, list[str]]:
    """Remplace le contenu de ``table`` par le CSV si celui-ci est valide. Renvoie (nb lignes, erreurs)."""
    df = lire_csv(fichier)
    erreurs = valider(cx, table, df)
    if erreurs or simulation:
        return len(df), erreurs
    regle = regles(cx)[table]
    for col in regle.numeriques:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col].astype(str).str.replace(",", ".", regex=False), errors="coerce")
    colonnes = [c for c in regle.colonnes if c in df.columns]
    with cx:
        if table == "poste":
            # Les postes sont référencés par les lignes : mise à jour / ajout, jamais de suppression
            marqueurs = ", ".join("?" * len(colonnes))
            maj = ", ".join(f"{c} = excluded.{c}" for c in colonnes if c != "id")
            cx.executemany(f"INSERT INTO poste ({', '.join(colonnes)}) VALUES ({marqueurs}) "  # noqa: S608
                           f"ON CONFLICT(id) DO UPDATE SET {maj}",
                           df[colonnes].astype(object).where(df[colonnes].notna(), None).values.tolist())
        else:
            cx.execute(f"DELETE FROM {table}")  # noqa: S608
            df[colonnes].to_sql(table, cx, if_exists="append", index=False)
    return len(df), []
