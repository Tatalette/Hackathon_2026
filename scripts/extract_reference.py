"""
Extrait du fichier Excel de référence EDF le réseau (postes, lignes) et les épisodes
d'indisponibilité des lignes, en JSON compact pour le mock du front
(`src/api/mock/data/reference.local.json`, non versionné comme l'Excel lui-même).

Bibliothèque standard uniquement (un .xlsx est un zip de XML) : aucune dépendance à installer.

Usage :
    python scripts/extract_disponibilites.py <chemin/vers/reseau_et_contraintes_reference.xlsx>

Format produit : pour chaque série (`histo`, `prev`), la période couverte et, par ligne, la liste
des épisodes `[debut, fin]` (heures ISO, `fin` incluse) pendant lesquels la ligne vaut 0.
Seuls les identifiants anonymisés (`PosteXX`, `PosteXX-PosteYY[_A|_B]`) sont conservés : tout autre
nom est signalé par sa position et ignoré, pour ne jamais recopier un nom réel (hypothèse H2).
"""

from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

NS = {
    'm': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
}
REL_NS = '{http://schemas.openxmlformats.org/package/2006/relationships}'
EXCEL_EPOCH = datetime(1899, 12, 30)
SERIES = {'histo': 'lignes_dispo_histo', 'prev': 'lignes_dispo_prev'}

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'src' / 'api' / 'mock' / 'data' / 'reference.local.json'
POSTE_RE = re.compile(r'Poste\d+')
LIGNE_RE = re.compile(r'Poste\d+-Poste\d+(?:_[AB])?')


def sheet_paths(z: zipfile.ZipFile) -> dict[str, str]:
    """Nom de feuille → chemin du XML dans l'archive."""
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    targets = {r.get('Id'): r.get('Target') for r in rels.iter(f'{REL_NS}Relationship')}
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    out = {}
    for s in wb.iterfind('m:sheets/m:sheet', NS):
        rid = s.get(f"{{{NS['r']}}}id")
        out[s.get('name')] = 'xl/' + targets[rid].lstrip('/').removeprefix('xl/')
    return out


def shared_strings(z: zipfile.ZipFile) -> list[str]:
    if 'xl/sharedStrings.xml' not in z.namelist():
        return []
    root = ET.fromstring(z.read('xl/sharedStrings.xml'))
    return [''.join(t.text or '' for t in si.iter(f"{{{NS['m']}}}t")) for si in root.iterfind('m:si', NS)]


def col_index(ref: str) -> int:
    letters = re.match(r'[A-Z]+', ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def iter_rows(z: zipfile.ZipFile, path: str, strings: list[str]):
    """Parcourt la feuille en flux (les feuilles horaires font ~11 Mo)."""
    tag_row = f"{{{NS['m']}}}row"
    tag_c = f"{{{NS['m']}}}c"
    tag_v = f"{{{NS['m']}}}v"
    with z.open(path) as f:
        for _, el in ET.iterparse(f):
            if el.tag != tag_row:
                continue
            row: dict[int, object] = {}
            for c in el.iter(tag_c):
                v = c.find(tag_v)
                if v is None or v.text is None:
                    continue
                kind = c.get('t')
                if kind == 's':
                    val: object = strings[int(v.text)]
                elif kind in ('str', 'inlineStr'):
                    val = v.text
                else:
                    val = float(v.text)
                row[col_index(c.get('r'))] = val
            el.clear()
            if row:
                width = max(row) + 1
                yield [row.get(i) for i in range(width)]


def to_datetime(value: object) -> datetime:
    if isinstance(value, float):
        dt = EXCEL_EPOCH + timedelta(days=value)
        return (dt + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)
    return datetime.fromisoformat(str(value).replace(' ', 'T')).replace(minute=0, second=0)


def iso(dt: datetime) -> str:
    return dt.strftime('%Y-%m-%dT%H:00:00')


def extract_series(z, path, strings, known: set[str]):
    rows = iter_rows(z, path, strings)
    header = next(rows)
    columns = {}
    for i, name in enumerate(header[1:], start=1):
        name = str(name).strip() if name is not None else ''
        if name in known:
            columns[i] = name
        else:
            print(f'  colonne {i} ignorée (nom non anonymisé)', file=sys.stderr)

    episodes: dict[str, list[list[str]]] = {name: [] for name in columns.values()}
    open_since: dict[str, datetime | None] = {name: None for name in columns.values()}
    first = last = None
    for row in rows:
        if row[0] is None:
            continue
        t = to_datetime(row[0])
        first = first or t
        last = t
        for i, name in columns.items():
            off = i < len(row) and row[i] is not None and float(row[i]) == 0
            if off and open_since[name] is None:
                open_since[name] = t
            elif not off and open_since[name] is not None:
                episodes[name].append([iso(open_since[name]), iso(t - timedelta(hours=1))])
                open_since[name] = None
    for name, start in open_since.items():
        if start is not None:
            episodes[name].append([iso(start), iso(last)])

    return {
        'debut': iso(first),
        'fin': iso(last),
        'pas': 'PT1H',
        'indisponibilites': {k: v for k, v in sorted(episodes.items()) if v},
    }


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    with zipfile.ZipFile(sys.argv[1]) as z:
        paths = sheet_paths(z)
        strings = shared_strings(z)
        data: dict[str, object] = {}

        postes = []
        for n, row in enumerate(list(iter_rows(z, paths['postes'], strings))[1:], start=2):
            if POSTE_RE.fullmatch(str(row[0]).strip()):
                postes.append({'id': str(row[0]).strip(), 'lat': row[1], 'lon': row[2]})
            else:
                print(f'  postes : ligne {n} ignorée (nom non anonymisé)', file=sys.stderr)
        known_postes = {p['id'] for p in postes}

        lignes = []
        for n, row in enumerate(list(iter_rows(z, paths['lignes'], strings))[1:], start=2):
            name = str(row[0]).strip()
            ends = re.sub(r'_[AB]$', '', name).split('-')
            if LIGNE_RE.fullmatch(name) and all(e in known_postes for e in ends):
                lignes.append(name)
            else:
                print(f'  lignes : ligne {n} ignorée (nom non anonymisé)', file=sys.stderr)
        known = set(lignes)
        data['postes'] = postes
        data['lignes'] = lignes
        print(f'{len(postes)} postes, {len(lignes)} lignes', file=sys.stderr)

        for key, sheet in SERIES.items():
            print(f'Lecture de {sheet}…', file=sys.stderr)
            data[key] = extract_series(z, paths[sheet], strings, known)
            n = sum(len(v) for v in data[key]['indisponibilites'].values())
            print(f"  {data[key]['debut']} → {data[key]['fin']}, {n} épisodes", file=sys.stderr)
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf-8')
    print(f'Écrit : {OUTPUT.relative_to(ROOT)}', file=sys.stderr)


if __name__ == '__main__':
    main()
