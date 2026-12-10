"""Import du fichier Excel de référence vers SQLite (idempotent, une seule transaction).

Les fonctions ``lire_*`` transforment les feuilles en DataFrames normalisés ;
``charger_base`` les écrit. Les tests utilisent ``charger_base`` avec un réseau jouet.
"""

from __future__ import annotations

import hashlib
import sqlite3
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd

from ..core.topology import parser_ligne, renommer_ligne
from .db import TABLES_DONNEES, creer_schema

FMT = "%Y-%m-%dT%H:%M:%S"


@dataclass
class DonneesNormalisees:
    postes: pd.DataFrame          # id, lat, lon, coord_approx, is_source
    lignes: pd.DataFrame          # id, poste_a, poste_b, circuit, liaison, tension_kv
    dispo: pd.DataFrame           # ts, ligne_id, source, valeur
    transits: pd.DataFrame        # ts, ligne_id, mw
    evenements: pd.DataFrame      # ligne_id, debut, fin, duree_h, coherent
    contraintes: pd.DataFrame     # ligne_id, numero, texte
    conso: pd.DataFrame           # poste_id, semaine, mw
    reprise: pd.DataFrame         # poste_id, saison, mw
    journal: list[tuple[str, str]] = field(default_factory=list)  # (niveau, message)


def _iso(serie: pd.Series) -> pd.Series:
    return pd.to_datetime(serie).dt.strftime(FMT)


def _large_vers_long(df: pd.DataFrame, col_ts: str, alias: dict[str, str], nom_valeur: str) -> pd.DataFrame:
    df = df.rename(columns={c: renommer_ligne(str(c), alias) for c in df.columns if c != col_ts})
    long = df.melt(id_vars=col_ts, var_name="ligne_id", value_name=nom_valeur).dropna()
    long["ts"] = _iso(long[col_ts])
    return long[["ts", "ligne_id", nom_valeur]]


def lire_excel(fichier: Path, cfg: dict[str, Any]) -> DonneesNormalisees:
    """Lit et normalise toutes les feuilles du fichier de référence."""
    f, c = cfg["excel"]["sheets"], cfg["excel"]["columns"]
    alias = (cfg.get("data_corrections") or {}).get("station_aliases") or {}
    tension = cfg["network"].get("tension_kv", 90)
    sources = set(cfg["network"].get("source_stations") or [])
    repli = cfg["network"].get("fallback_coordinates") or {}
    xls = pd.ExcelFile(fichier)
    journal: list[tuple[str, str]] = []

    # Lignes (alias appliqués) puis postes
    lignes = [parser_ligne(str(n), alias, tension) for n in pd.read_excel(xls, f["lignes"])[c["ligne_id"]]]
    lignes_df = pd.DataFrame([vars(lg) for lg in lignes])
    if alias:
        journal.append(("info", f"Alias d'extrémités appliqués : {len(alias)}"))

    postes = pd.read_excel(xls, f["postes"]).rename(columns={c["poste_id"]: "id", c["lat"]: "lat", c["lon"]: "lon"})
    postes = postes[["id", "lat", "lon"]].assign(coord_approx=0)
    for p in sorted((set(lignes_df.poste_a) | set(lignes_df.poste_b)) - set(postes.id)):
        lat, lon = repli.get(p, (None, None))
        postes.loc[len(postes)] = [p, lat, lon, 1]
        # Le nom n'est pas journalisé : il peut s'agir d'un nom réel (H2)
        journal.append(("warning", "Extrémité de ligne absente de la feuille postes (déclarer un alias "
                                   "dans config.local.yaml)"))
    postes["is_source"] = postes.id.isin(sources).astype(int)
    for s in sorted(sources - set(postes.id)):
        journal.append(("warning", f"Poste source configuré inconnu : {s}"))

    # Séries horaires
    dispo = pd.concat([
        _large_vers_long(pd.read_excel(xls, f[feuille]), c["timestamp"], alias, "valeur").assign(source=src)
        for src, feuille in (("histo", "dispo_histo"), ("prev", "dispo_prev"))
    ])
    dispo["valeur"] = dispo["valeur"].astype(int)
    transits = _large_vers_long(pd.read_excel(xls, f["transits"]), c["timestamp"], alias, "mw")

    # Événements prévisionnels, avec contrôle de cohérence (H5 : bornes incluses)
    ev = pd.read_excel(xls, f["evenements"])
    evenements = pd.DataFrame({
        "ligne_id": [renommer_ligne(str(n), alias) for n in ev[c["evenement_ligne"]]],
        "debut": _iso(ev[c["evenement_debut"]]),
        "fin": _iso(ev[c["evenement_fin"]]),
        "duree_h": ev[c["evenement_duree"]].astype(int),
    })
    prev_zero = set(map(tuple, dispo.query("source == 'prev' and valeur == 0")[["ligne_id", "ts"]].values))
    coherents = []
    for e in evenements.itertuples():
        heures = pd.date_range(e.debut, e.fin, freq="h").strftime(FMT)
        coherents.append(int(len(heures) == e.duree_h and all((e.ligne_id, h) in prev_zero for h in heures)))
    evenements["coherent"] = coherents
    if not all(coherents):
        journal.append(("warning", f"{len(coherents) - sum(coherents)} événement(s) incohérent(s) avec la série"))

    ct = pd.read_excel(xls, f["contraintes"])
    contraintes = pd.DataFrame({
        "ligne_id": [renommer_ligne(str(n), alias) for n in ct[c["contrainte_ligne"]]],
        "numero": ct[c["contrainte_numero"]].astype(int),
        "texte": ct[c["contrainte_texte"]].astype(str),
    })

    conso, reprise = lire_matrice_conso(pd.read_excel(xls, f["conso"], header=None), cfg["excel"]["conso_matrix"])
    journal.append(("info", f"{len(postes)} postes, {len(lignes_df)} lignes, {len(evenements)} événements"))
    return DonneesNormalisees(postes, lignes_df, dispo, transits, evenements, contraintes, conso, reprise, journal)


def lire_matrice_conso(brut: pd.DataFrame, m: dict[str, int]) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Restructure la matrice ``contrainte_postes_antenne`` : noms des postes sur la 4e ligne."""
    colonnes = {i: str(v) for i, v in brut.iloc[m["row_postes"], 1:].items() if pd.notna(v)}
    reprise = [{"poste_id": p, "saison": saison, "mw": None if pd.isna(brut.iat[row, i]) else float(brut.iat[row, i])}
               for saison, row in (("hiver", m["row_limite_hiver"]), ("ete", m["row_limite_ete"]))
               for i, p in colonnes.items()]
    conso = [{"poste_id": p, "semaine": int(r.iloc[0]), "mw": float(r.iloc[i])}
             for _, r in brut.iloc[m["first_row_semaines"]:].iterrows() if pd.notna(r.iloc[0])
             for i, p in colonnes.items() if pd.notna(r.iloc[i])]
    return pd.DataFrame(conso), pd.DataFrame(reprise)


def charger_base(cx: sqlite3.Connection, d: DonneesNormalisees, fichier: str = "", sha256: str = "",
                 cx_histo: sqlite3.Connection | None = None) -> None:
    """Vide puis recharge toutes les tables dans une seule transaction (import idempotent).

    Avec ``cx_histo``, les séries du passé (disponibilités 2025, transits) vont dans la base
    historique ; la base principale ne garde que le prévisionnel. Sans elle, tout va dans ``cx``.
    """
    creer_schema(cx)
    dispo_principale, transits_principale = d.dispo, d.transits
    if cx_histo is not None:
        creer_schema(cx_histo, "historique")
        dispo_principale = d.dispo[d.dispo.source != "histo"]
        transits_principale = d.transits.iloc[0:0]
        maintenant = datetime.now().strftime(FMT)
        with cx_histo:
            cx_histo.execute("DELETE FROM dispo")
            cx_histo.execute("DELETE FROM transit")
            cx_histo.executemany("INSERT INTO dispo(ts, ligne_id, source, valeur) VALUES (?,?,?,?)",
                                 d.dispo.loc[d.dispo.source == "histo", ["ts", "ligne_id", "source", "valeur"]]
                                 .itertuples(index=False, name=None))
            cx_histo.executemany("INSERT INTO transit(ts, ligne_id, mw) VALUES (?,?,?)",
                                 d.transits.itertuples(index=False, name=None))
            cx_histo.execute("INSERT INTO import_log(run_at, fichier, sha256, message) VALUES (?,?,?,?)",
                             (maintenant, fichier, sha256, f"{len(d.dispo[d.dispo.source == 'histo'])} valeurs"))
    with cx:
        for table in TABLES_DONNEES:
            cx.execute(f"DELETE FROM {table}")  # noqa: S608 - noms de tables internes, pas d'entrée utilisateur
        d.postes[["id", "lat", "lon", "coord_approx", "is_source"]].to_sql("poste", cx, if_exists="append", index=False)
        d.lignes[["id", "poste_a", "poste_b", "circuit", "liaison", "tension_kv"]].to_sql(
            "ligne", cx, if_exists="append", index=False)
        cx.executemany("INSERT INTO dispo(ts, ligne_id, source, valeur) VALUES (?,?,?,?)",
                       dispo_principale[["ts", "ligne_id", "source", "valeur"]].itertuples(index=False, name=None))
        cx.executemany("INSERT INTO transit(ts, ligne_id, mw) VALUES (?,?,?)",
                       transits_principale.itertuples(index=False, name=None))
        d.evenements.to_sql("evenement", cx, if_exists="append", index=False)
        d.contraintes.to_sql("contrainte", cx, if_exists="append", index=False)
        d.conso.to_sql("conso_semaine", cx, if_exists="append", index=False)
        d.reprise.to_sql("limite_reprise", cx, if_exists="append", index=False)
        maintenant = datetime.now().strftime(FMT)
        cx.executemany("INSERT INTO import_log(run_at, fichier, sha256, niveau, message) VALUES (?,?,?,?,?)",
                       [(maintenant, fichier, sha256, n, msg) for n, msg in d.journal])


def sha256_fichier(fichier: Path) -> str:
    return hashlib.sha256(fichier.read_bytes()).hexdigest()
