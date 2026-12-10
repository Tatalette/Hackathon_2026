"""Exploration du fichier de référence ``reseau_et_contraintes_reference.xlsx``.

Étape 1 du projet : décrire la structure RÉELLE de chaque feuille (colonnes, types,
valeurs distinctes, bornes) et signaler les incohérences, sans rien supposer.
Le script ne modifie aucune donnée : il produit un rapport Markdown.

Usage ::

    python scripts/explore_data.py [chemin_excel] [--out docs/exploration_donnees.md]
"""

from __future__ import annotations

import argparse
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

import networkx as nx
import pandas as pd
import yaml

DEFAULT_XLSX = Path("data/raw/reseau_et_contraintes_reference.xlsx")
DEFAULT_OUT = Path("docs/exploration_donnees.md")
CONFIG_FILES = (Path("config/config.yaml"), Path("config/config.local.yaml"))

# Nom de ligne : EXTREMITE_A-EXTREMITE_B avec suffixe de circuit facultatif (_A, _B, ...).
# Les extrémités sont normalement anonymisées (PosteXX) ; tout autre nom est signalé.
LINE_RE = re.compile(r"^(?P<a>[^-_]+)-(?P<b>[^-_]+)(?:_(?P<circuit>[A-Z]))?$")
ANON_RE = re.compile(r"^Poste\d+$")
HOURLY_SHEETS = ("lignes_dispo_histo", "lignes_dispo_prev", "lignes_puissance_histo")


@dataclass
class Report:
    """Accumule les sections du rapport et la liste des anomalies détectées."""

    lines: list[str] = field(default_factory=list)
    issues: list[str] = field(default_factory=list)

    def h(self, title: str, level: int = 2) -> None:
        self.lines += ["", f"{'#' * level} {title}", ""]

    def p(self, text: str = "") -> None:
        self.lines.append(text)

    def table(self, df: pd.DataFrame) -> None:
        self.lines += [df.to_markdown(index=False), ""]

    def issue(self, text: str) -> None:
        self.issues.append(text)
        self.lines.append(f"- ⚠️ {text}")

    def render(self) -> str:
        head = [
            "# Rapport d'exploration des données",
            "",
            "Généré par `scripts/explore_data.py` — ne pas éditer à la main.",
            "",
            "## Synthèse des anomalies",
            "",
            *([f"- {i}" for i in self.issues] or ["- Aucune anomalie détectée."]),
        ]
        return "\n".join(head + self.lines) + "\n"


def describe_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Résumé colonne par colonne : type, valeurs manquantes, nombre de valeurs distinctes."""
    return pd.DataFrame(
        {
            "colonne": df.columns.astype(str),
            "type": [str(t) for t in df.dtypes],
            "manquants": df.isna().sum().values,
            "distincts": df.nunique().values,
        }
    )


def parse_line_name(name: str) -> tuple[str, str, str | None] | None:
    """Retourne (poste_a, poste_b, circuit) ou None si le nom ne suit pas le motif attendu."""
    m = LINE_RE.match(name)
    return (m["a"], m["b"], m["circuit"]) if m else None


def load_station_aliases() -> dict[str, str]:
    """Corrections de noms d'extrémités : config.yaml puis config.local.yaml (prioritaire)."""
    aliases: dict[str, str] = {}
    for path in CONFIG_FILES:
        if path.exists():
            cfg = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
            aliases |= (cfg.get("data_corrections") or {}).get("station_aliases") or {}
    return aliases


def make_line_renamer(aliases: dict[str, str]):
    """Fonction qui réécrit un nom de ligne en remplaçant les extrémités aliasées."""

    def rename(name: str) -> str:
        parsed = parse_line_name(str(name))
        if parsed is None or not (set(parsed[:2]) & aliases.keys()):
            return name
        a, b, circuit = (aliases.get(parsed[0], parsed[0]), aliases.get(parsed[1], parsed[1]), parsed[2])
        return f"{a}-{b}" + (f"_{circuit}" if circuit else "")

    return rename


def apply_corrections(sheets: dict[str, pd.DataFrame], aliases: dict[str, str]) -> int:
    """Applique les alias aux noms de lignes de toutes les feuilles ; retourne le nb de renommages."""
    rename = make_line_renamer(aliases)
    renamed = {n for n in sheets["lignes"]["name"] if rename(n) != n}
    sheets["lignes"]["name"] = sheets["lignes"]["name"].map(rename)
    sheets["evenements_prev"]["name"] = sheets["evenements_prev"]["name"].map(rename)
    sheets["contraintes_texte"]["line"] = sheets["contraintes_texte"]["line"].map(rename)
    for s in HOURLY_SHEETS:
        sheets[s] = sheets[s].rename(columns=rename)
    return len(renamed)


# --------------------------------------------------------------------------- feuilles


def explore_postes(r: Report, df: pd.DataFrame) -> set[str]:
    r.h("Feuille `postes`")
    r.p(f"{len(df)} lignes, colonnes : {list(df.columns)}")
    r.table(describe_columns(df))
    if df["name"].duplicated().any():
        r.issue(f"postes : noms en double {df.loc[df['name'].duplicated(), 'name'].tolist()}")
    for col, lo, hi in (("Latitude", 41.3, 43.1), ("Longitude", 8.5, 9.6)):
        out = df[(df[col] < lo) | (df[col] > hi)]
        r.p(f"- {col} : min {df[col].min():.4f}, max {df[col].max():.4f}")
        if len(out):
            r.issue(f"postes : {col} hors de l'emprise de la Corse pour {out['name'].tolist()}")
    dup_xy = df[df.duplicated(["Latitude", "Longitude"], keep=False)]
    if len(dup_xy):
        r.issue(f"postes : coordonnées identiques pour {dup_xy['name'].tolist()}")
    return set(df["name"])


def explore_lignes(r: Report, df: pd.DataFrame, postes: set[str]) -> pd.DataFrame:
    r.h("Feuille `lignes`")
    r.p(f"{len(df)} lignes, colonnes : {list(df.columns)}")
    if df["name"].duplicated().any():
        r.issue(f"lignes : noms en double {df.loc[df['name'].duplicated(), 'name'].tolist()}")

    rows = []
    for name in df["name"]:
        parsed = parse_line_name(name)
        if parsed is None:
            r.issue(f"lignes : nom non conforme au motif A-B[_X] : `{name}`")
            continue
        for end in parsed[:2]:
            if not ANON_RE.match(end):
                r.issue(f"lignes : extrémité non anonymisée `{end}` dans `{name}` "
                        "(nom réel ? à retirer du dépôt public)")
        rows.append({"name": name, "poste_a": parsed[0], "poste_b": parsed[1], "circuit": parsed[2]})
    topo = pd.DataFrame(rows)

    unknown = (set(topo["poste_a"]) | set(topo["poste_b"])) - postes
    if unknown:
        r.issue(f"lignes : extrémités absentes de `postes` : {sorted(unknown)}")
    isolated = postes - set(topo["poste_a"]) - set(topo["poste_b"])
    if isolated:
        r.issue(f"postes sans aucune ligne raccordée : {sorted(isolated)}")

    loops = topo[topo["poste_a"] == topo["poste_b"]]
    if len(loops):
        r.issue(f"lignes : boucle sur un même poste {loops['name'].tolist()}")

    topo["paire"] = topo.apply(lambda x: "-".join(sorted((x.poste_a, x.poste_b))), axis=1)
    multi = topo.groupby("paire")["name"].apply(list)
    multi = multi[multi.str.len() > 1]
    r.p(f"- Liaisons à circuits multiples ({len(multi)}) :")
    for paire, names in multi.items():
        r.p(f"  - {paire} : {names}")
    lonely_suffix = topo[topo["circuit"].notna() & ~topo["paire"].isin(multi.index)]
    if len(lonely_suffix):
        r.issue(f"lignes : suffixe de circuit sans circuit jumeau {lonely_suffix['name'].tolist()}")
    no_suffix_multi = topo[topo["circuit"].isna() & topo["paire"].isin(multi.index)]
    if len(no_suffix_multi):
        r.issue(f"lignes : circuits parallèles sans suffixe {no_suffix_multi['name'].tolist()}")

    g = nx.MultiGraph()
    g.add_nodes_from(sorted(postes))
    g.add_edges_from((x.poste_a, x.poste_b, x.name) for x in topo.itertuples())
    comps = list(nx.connected_components(g))
    r.p(f"- Graphe : {g.number_of_nodes()} nœuds, {g.number_of_edges()} arêtes, "
        f"{len(comps)} composante(s) connexe(s)")
    if len(comps) > 1:
        r.issue(f"réseau non connexe : composantes {[sorted(c) for c in comps]}")
    deg = Counter(dict(g.degree()))
    r.p(f"- Degré des postes (nb de circuits) : {dict(sorted(Counter(deg.values()).items()))} "
        "(degré → nombre de postes)")
    r.p(f"- Postes de degré 1 (antennes) : {sorted(n for n, d in deg.items() if d == 1)}")
    r.p(f"- Postes de degré max : {deg.most_common(5)}")
    return topo


def explore_hourly(r: Report, name: str, df: pd.DataFrame, lignes: set[str]) -> pd.DataFrame:
    r.h(f"Feuille `{name}`")
    ts = pd.to_datetime(df["timestamp"], errors="coerce")
    r.p(f"{len(df)} lignes × {df.shape[1]} colonnes (1 timestamp + {df.shape[1] - 1} lignes)")
    r.p(f"- Période : {ts.min()} → {ts.max()}")
    if ts.isna().any():
        r.issue(f"{name} : {ts.isna().sum()} timestamps illisibles")
    if ts.duplicated().any():
        r.issue(f"{name} : {ts.duplicated().sum()} timestamps en double "
                f"(ex. {ts[ts.duplicated()].head(3).tolist()})")
    steps = ts.diff().dropna().value_counts()
    r.p(f"- Pas de temps observés : {dict(steps)}")
    if len(steps) > 1:
        r.issue(f"{name} : pas de temps irrégulier {dict(steps)}")
    expected = pd.date_range(ts.min(), ts.max(), freq="h")
    missing = expected.difference(ts)
    if len(missing):
        r.issue(f"{name} : {len(missing)} heures manquantes (ex. {list(missing[:3])})")

    cols = set(df.columns) - {"timestamp"}
    if cols - lignes:
        r.issue(f"{name} : colonnes inconnues de `lignes` : {sorted(cols - lignes)}")
    if lignes - cols:
        r.issue(f"{name} : lignes absentes des colonnes : {sorted(lignes - cols)}")

    values = df.drop(columns="timestamp")
    r.p(f"- Types des valeurs : {dict(Counter(str(t) for t in values.dtypes))}")
    n_nan = int(values.isna().sum().sum())
    if n_nan:
        r.issue(f"{name} : {n_nan} valeurs manquantes")
    uniques = pd.unique(values.values.ravel())
    if len(uniques) <= 20:
        counts = pd.Series(values.values.ravel()).value_counts(dropna=False)
        r.p(f"- Valeurs distinctes (occurrences) : {dict(counts)}")
    else:
        flat = values.stack()
        r.p(f"- Valeurs numériques : min {flat.min():.3f}, max {flat.max():.3f}, "
            f"moyenne {flat.mean():.3f}, nb de zéros {(flat == 0).sum()}, "
            f"nb de négatifs {(flat < 0).sum()}")
    out = values.copy()
    out.index = ts
    return out


def episodes(series: pd.Series) -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    """Plages contiguës où la série vaut 0 (indisponibilité), bornes incluses."""
    off = series.eq(0)
    groups = (off != off.shift()).cumsum()
    return [(g.index[0], g.index[-1]) for _, g in series[off].groupby(groups[off])]


def explore_availability(r: Report, name: str, dispo: pd.DataFrame) -> None:
    """Statistiques d'indisponibilité par ligne pour une feuille de disponibilité."""
    stats = []
    for col in dispo.columns:
        eps = episodes(dispo[col])
        if eps:
            durations = [(e - b) / pd.Timedelta(hours=1) + 1 for b, e in eps]
            stats.append({"ligne": col, "episodes": len(eps), "heures_off": int(sum(durations)),
                          "duree_max_h": int(max(durations))})
    r.p(f"- Lignes ayant au moins une indisponibilité : {len(stats)} / {dispo.shape[1]}")
    if stats:
        r.table(pd.DataFrame(stats).sort_values("heures_off", ascending=False).head(15))
    simultaneous = (dispo == 0).sum(axis=1)
    r.p(f"- Nombre max de lignes indisponibles simultanément : {simultaneous.max()} "
        f"(le {simultaneous.idxmax()})")


def explore_events(r: Report, ev: pd.DataFrame, lignes: set[str], prev: pd.DataFrame) -> None:
    r.h("Feuille `evenements_prev`")
    r.p(f"{len(ev)} événements, colonnes : {list(ev.columns)}")
    r.table(describe_columns(ev))
    ev = ev.copy()
    ev["outage_begin"] = pd.to_datetime(ev["outage_begin"], errors="coerce")
    ev["outage_end"] = pd.to_datetime(ev["outage_end"], errors="coerce")
    r.p(f"- Période : {ev['outage_begin'].min()} → {ev['outage_end'].max()}")

    if set(ev["name"]) - lignes:
        r.issue(f"evenements_prev : lignes inconnues {sorted(set(ev['name']) - lignes)}")
    bad_order = ev[ev["outage_end"] < ev["outage_begin"]]
    if len(bad_order):
        r.issue(f"evenements_prev : fin avant début pour {len(bad_order)} événement(s)")

    # Convention de durée à valider : écart brut ou nombre d'heures « pleines » inclusives.
    span_h = (ev["outage_end"] - ev["outage_begin"]) / pd.Timedelta(hours=1)
    ev["ecart_h"] = span_h
    conv = {
        "duration_h == fin - début": (ev["duration_h"] == span_h).sum(),
        "duration_h == fin - début + 1 (inclusif)": (ev["duration_h"] == span_h + 1).sum(),
    }
    r.p(f"- Convention de durée (nb d'événements compatibles sur {len(ev)}) : {conv}")
    other = ev[(ev["duration_h"] != span_h) & (ev["duration_h"] != span_h + 1)]
    if len(other):
        r.issue(f"evenements_prev : {len(other)} durée(s) incohérente(s) avec les dates")
        r.table(other[["name", "outage_begin", "outage_end", "duration_h", "ecart_h"]])

    # Chevauchements d'événements sur une même ligne.
    overlaps = []
    for name, grp in ev.sort_values("outage_begin").groupby("name"):
        rows = grp.to_dict("records")
        for a, b in zip(rows, rows[1:]):
            if b["outage_begin"] <= a["outage_end"]:
                overlaps.append(f"{name} : {a['outage_begin']}→{a['outage_end']} "
                                f"et {b['outage_begin']}→{b['outage_end']}")
    if overlaps:
        r.issue(f"evenements_prev : {len(overlaps)} chevauchement(s) sur une même ligne")
        for o in overlaps:
            r.p(f"  - {o}")

    # Cohérence avec lignes_dispo_prev : chaque heure d'événement doit valoir 0, et chaque 0 doit
    # être couvert par un événement.
    covered = pd.DataFrame(False, index=prev.index, columns=prev.columns)
    not_zero = []
    for e in ev.dropna(subset=["outage_begin", "outage_end"]).itertuples():
        if e.name not in prev.columns:
            continue
        mask = (prev.index >= e.outage_begin) & (prev.index <= e.outage_end)
        covered.loc[mask, e.name] = True
        nz = int((prev.loc[mask, e.name] != 0).sum())
        if nz:
            not_zero.append(f"{e.name} {e.outage_begin}→{e.outage_end} : {nz} h à 1")
    r.p(f"- Événements dont au moins une heure n'est pas à 0 dans `lignes_dispo_prev` : {len(not_zero)}")
    for x in not_zero[:20]:
        r.p(f"  - {x}")
    if not_zero:
        r.issue(f"evenements_prev vs lignes_dispo_prev : {len(not_zero)} événement(s) "
                "partiellement disponibles dans la série horaire (bornes incluses/exclues ?)")
    orphan = ((prev == 0) & ~covered).sum()
    orphan = orphan[orphan > 0]
    r.p(f"- Heures à 0 dans `lignes_dispo_prev` non couvertes par un événement : {int(orphan.sum())}")
    if len(orphan):
        r.issue(f"lignes_dispo_prev : {int(orphan.sum())} h d'indisponibilité sans événement "
                f"({dict(orphan)})")


def explore_power_vs_dispo(r: Report, power: pd.DataFrame, dispo: pd.DataFrame) -> None:
    r.h("Cohérence `lignes_puissance_histo` ↔ `lignes_dispo_histo`")
    common = power.columns.intersection(dispo.columns)
    p, d = power[common].align(dispo[common], join="inner")
    off_with_power = int(((d == 0) & (p.abs() > 1e-6)).sum().sum())
    on_without_power = int(((d == 1) & (p.abs() <= 1e-6)).sum().sum())
    r.p(f"- Heures « indisponible » avec transit non nul : {off_with_power}")
    r.p(f"- Heures « disponible » avec transit nul : {on_without_power}")
    if off_with_power:
        r.issue(f"transits non nuls sur des lignes indisponibles : {off_with_power} h")
    r.p("- Unité des transits non précisée (MW supposés, signe = sens du transit ?) : à valider.")


def explore_contraintes(r: Report, df: pd.DataFrame, lignes: set[str]) -> None:
    r.h("Feuille `contraintes_texte`")
    r.p(f"{len(df)} contraintes, colonnes : {list(df.columns)}")
    r.table(describe_columns(df))
    if set(df["line"]) - lignes:
        r.issue(f"contraintes_texte : lignes inconnues {sorted(set(df['line']) - lignes)}")
    r.p(f"- Lignes couvertes : {df['line'].nunique()} / {len(lignes)} ; "
        f"sans contrainte : {sorted(lignes - set(df['line']))}")
    r.p(f"- Nb de contraintes par ligne : {dict(Counter(df.groupby('line').size()))}")
    dup = df[df.duplicated(["line", "constraint number"], keep=False)]
    if len(dup):
        r.issue(f"contraintes_texte : numéros de contrainte en double {dup['line'].unique().tolist()}")
    r.p(f"- Exemple : « {df.iloc[0]['texte']} »")


def explore_antenne(r: Report, raw: pd.DataFrame, postes: set[str]) -> None:
    r.h("Feuille `contrainte_postes_antenne` (matrice brute)")
    r.p(f"Dimensions brutes : {raw.shape}. Aperçu des 5 premières lignes, 6 premières colonnes :")
    r.p("```")
    r.p(raw.iloc[:5, :6].to_string())
    r.p("```")
    labels = raw.iloc[:3, 0].tolist()
    r.p(f"- Libellés des 3 premières lignes (colonne A) : {labels}")
    names = raw.iloc[3, 1:]
    valid = names.dropna()
    r.p(f"- Postes listés ligne 4 : {len(valid)} — {valid.tolist()}")
    if set(valid) - postes:
        r.issue(f"contrainte_postes_antenne : postes inconnus {sorted(set(valid) - postes)}")
    r.p(f"- Postes du référentiel absents de la matrice : {sorted(postes - set(valid))}")
    if len(valid) < len(names):
        r.issue(f"contrainte_postes_antenne : {len(names) - len(valid)} colonne(s) sans nom de poste")

    weeks = pd.to_numeric(raw.iloc[4:, 0], errors="coerce")
    r.p(f"- Index des lignes de données (col A) : {weeks.min()} → {weeks.max()}, "
        f"{weeks.notna().sum()} valeurs, non numériques : {int(weeks.isna().sum())}")
    if weeks.notna().sum() and sorted(weeks.dropna().astype(int)) != list(range(1, int(weeks.max()) + 1)):
        r.issue("contrainte_postes_antenne : numéros de semaine non contigus")
    tail = raw.iloc[4:][weeks.isna().values]
    if len(tail):
        r.p("- Lignes finales non numériques (à examiner) :")
        r.p("```")
        r.p(tail.iloc[:, :6].to_string())
        r.p("```")

    cons = raw.iloc[4:, 1:][weeks.notna().values].apply(pd.to_numeric, errors="coerce")
    cons.columns = names.values
    cons = cons.loc[:, cons.columns.notna()]
    r.p(f"- Consommations : min {cons.min().min():.2f}, max {cons.max().max():.2f} "
        f"(unité supposée MW), manquants {int(cons.isna().sum().sum())}")

    limits = raw.iloc[1:3, 1:].apply(pd.to_numeric, errors="coerce")
    limits.columns = names.values
    limits = limits.loc[:, limits.columns.notna()]
    limits.index = ["hiver", "ete"]
    r.p("- Limites de reprise N-2 (hiver / été) :")
    r.table(limits.T.reset_index(names="poste"))
    over = [(p, s, float(cons[p].max()), float(limits.loc[s, p]))
            for p in limits.columns for s in ("hiver", "ete")
            if pd.notna(limits.loc[s, p]) and cons[p].max() > limits.loc[s, p]]
    r.p(f"- Postes dont la conso max dépasse la limite de reprise (sur l'année) : {len(over)}")
    for p, s, c, lim in over:
        r.p(f"  - {p} ({s}) : conso max {c:.1f} > limite {lim:.1f}")
    no_limit = limits.columns[limits.isna().any()].tolist()
    if no_limit:
        r.issue(f"contrainte_postes_antenne : limites de reprise manquantes pour {no_limit}")
    r.p("- Saisons hiver / été : bornes (semaines) non fournies → à valider avec EDF.")


# --------------------------------------------------------------------------- main


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("xlsx", nargs="?", type=Path, default=DEFAULT_XLSX)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    xls = pd.ExcelFile(args.xlsx)
    sheets = {s: pd.read_excel(xls, s) for s in xls.sheet_names if s != "contrainte_postes_antenne"}
    n_renamed = apply_corrections(sheets, load_station_aliases())

    r = Report()
    r.h("Feuilles présentes")
    r.p(", ".join(f"`{s}`" for s in xls.sheet_names))
    # Les noms corrigés ne sont pas cités : ils révéleraient l'identité de postes anonymisés.
    r.p(f"\nCorrections de noms appliquées depuis la configuration locale : {n_renamed} ligne(s).")

    postes = explore_postes(r, sheets["postes"])
    topo = explore_lignes(r, sheets["lignes"], postes)
    lignes = set(topo["name"])

    hourly = {s: explore_hourly(r, s, sheets[s], lignes) for s in HOURLY_SHEETS}
    for s in ("lignes_dispo_histo", "lignes_dispo_prev"):
        r.h(f"Indisponibilités dans `{s}`", level=3)
        explore_availability(r, s, hourly[s])

    explore_events(r, sheets["evenements_prev"], lignes, hourly["lignes_dispo_prev"])
    explore_power_vs_dispo(r, hourly["lignes_puissance_histo"], hourly["lignes_dispo_histo"])
    explore_contraintes(r, sheets["contraintes_texte"], lignes)
    explore_antenne(r, pd.read_excel(xls, "contrainte_postes_antenne", header=None), postes)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(r.render(), encoding="utf-8")
    print(f"Rapport écrit dans {args.out} — {len(r.issues)} anomalie(s) :")
    for i in r.issues:
        print(f"  - {i}")


if __name__ == "__main__":
    main()
