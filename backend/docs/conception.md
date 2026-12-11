# Proposition de conception (à valider avant l'étape 2)

## 1. Arborescence

```
Hackathon_2026/
├── README.md                    installation, lancement, démo
├── pyproject.toml               dépendances (uv) + config pytest
├── config/
│   └── config.yaml              chemins, sources, états, seuils, saisons, couleurs, CORS
├── data/
│   ├── raw/                     Excel source (non versionné)
│   ├── demo/                    jeu de démonstration anonymisé (versionné)
│   └── htb.db                   base SQLite générée (non versionnée)
├── scripts/
│   ├── explore_data.py          étape 1 : rapport d'exploration
│   ├── init_db.py               création du schéma
│   ├── import_data.py           Excel → SQLite, contrôles, rapport d'import
│   └── make_demo_dataset.py     génère data/demo/ à partir du jeu de référence
├── backend/
│   ├── config.py                chargement et validation de config.yaml (Pydantic)
│   ├── core/                    logique métier pure : aucun import FastAPI ni SQL
│   │   ├── models.py            dataclasses : Poste, Ligne, Element, EtatReseau, Alerte...
│   │   ├── topology.py          parsing des noms, construction du nx.MultiGraph
│   │   ├── state.py             etat_reseau(date, consignations) à partir des séries
│   │   ├── n1.py                analyse_n1 : isolés, pertes simulées, SPOF, chemins
│   │   ├── secours.py           analyse_secours : conso vs reprise, déficit, statut
│   │   └── compare.py           différences entre deux états
│   ├── data/                    accès base
│   │   ├── db.py                connexion SQLite, schéma (SQL)
│   │   └── repository.py        requêtes : référentiel, état à t, événements, conso...
│   ├── app/                     couche HTTP
│   │   ├── main.py              création de l'app FastAPI, CORS, gestion d'erreurs
│   │   ├── api/                 routers : config, network, timeline, events, simulation, reports
│   │   ├── schemas/             modèles Pydantic des requêtes et réponses
│   │   └── services/            orchestration : repository → core → schémas
│   └── reports/
│       ├── map_render.py        carte matplotlib (contour Corse GeoJSON)
│       ├── builders/            docx.py, pptx.py, html.py (Jinja2), pdf.py (LibreOffice)
│       └── templates/           gabarits Jinja2
├── tests/
│   ├── conftest.py              réseau jouet, base temporaire, client API
│   ├── test_import.py
│   ├── test_topology.py         suffixes _A/_B, circuits parallèles
│   ├── test_n1.py               réseau jouet à résultat connu
│   ├── test_secours.py
│   ├── test_api.py
│   └── test_cas_reference.py    cas de la notice, paramétré (skip tant que non mappé)
└── docs/
    ├── exploration_donnees.md   généré par l'étape 1
    ├── hypotheses.md
    ├── architecture.md          (avec schéma Mermaid)
    └── limites.md
```

Règle de dépendance : `app → services → (core, data)`. `core` ne dépend de rien d'autre que
NetworkX et la bibliothèque standard : il est réutilisable hors API (notebook, CLI).

## 2. Schéma SQLite

```sql
CREATE TABLE poste (
    id          TEXT PRIMARY KEY,          -- PosteXX (ou alias anonymisé)
    lat         REAL,                      -- NULL si inconnue
    lon         REAL,
    coord_approx INTEGER NOT NULL DEFAULT 0,
    is_source   INTEGER NOT NULL DEFAULT 0 -- recopié depuis la config à l'import
);

CREATE TABLE ligne (
    id          TEXT PRIMARY KEY,          -- nom complet, suffixe inclus : Poste11-Poste21_A
    poste_a     TEXT NOT NULL REFERENCES poste(id),
    poste_b     TEXT NOT NULL REFERENCES poste(id),
    circuit     TEXT,                      -- 'A', 'B' ou NULL
    liaison     TEXT NOT NULL,             -- paire triée sans suffixe : Poste11-Poste21
    tension_kv  INTEGER NOT NULL DEFAULT 90
);

-- Séries horaires en format long ; 'source' distingue historique et prévision.
CREATE TABLE dispo (
    ts       TEXT NOT NULL,                -- ISO 8601, heure pleine
    ligne_id TEXT NOT NULL REFERENCES ligne(id),
    source   TEXT NOT NULL CHECK (source IN ('histo', 'prev')),
    valeur   INTEGER NOT NULL,             -- valeur brute (0/1), interprétée via la config
    PRIMARY KEY (source, ts, ligne_id)
) WITHOUT ROWID;

CREATE TABLE transit (
    ts       TEXT NOT NULL,
    ligne_id TEXT NOT NULL REFERENCES ligne(id),
    mw       REAL NOT NULL,
    PRIMARY KEY (ts, ligne_id)
) WITHOUT ROWID;

CREATE TABLE evenement (
    id          INTEGER PRIMARY KEY,
    ligne_id    TEXT NOT NULL REFERENCES ligne(id),
    debut       TEXT NOT NULL,
    fin         TEXT NOT NULL,             -- borne incluse (hypothèse H5)
    duree_h     INTEGER NOT NULL,
    coherent    INTEGER NOT NULL           -- 1 si durée et série horaire concordent
);

CREATE TABLE contrainte (
    ligne_id  TEXT NOT NULL REFERENCES ligne(id),
    numero    INTEGER NOT NULL,
    texte     TEXT NOT NULL,
    PRIMARY KEY (ligne_id, numero)
);

CREATE TABLE conso_semaine (
    poste_id  TEXT NOT NULL REFERENCES poste(id),
    semaine   INTEGER NOT NULL CHECK (semaine BETWEEN 1 AND 53),
    mw        REAL NOT NULL,
    PRIMARY KEY (poste_id, semaine)
);

CREATE TABLE limite_reprise (
    poste_id  TEXT NOT NULL REFERENCES poste(id),
    saison    TEXT NOT NULL CHECK (saison IN ('hiver', 'ete')),
    mw        REAL,                        -- NULL = inconnue (Poste29)
    PRIMARY KEY (poste_id, saison)
);

CREATE TABLE import_log (
    id        INTEGER PRIMARY KEY,
    run_at    TEXT NOT NULL,
    fichier   TEXT NOT NULL,
    sha256    TEXT NOT NULL,
    niveau    TEXT NOT NULL,               -- info / warning / error
    message   TEXT NOT NULL
);
```

Volume : 2 × 8 760 × 48 ≈ 840 000 lignes de disponibilité et 420 000 de transit, soit
quelques dizaines de Mo. Pour un état à t, la requête porte sur 48 lignes grâce à la clé
primaire. Import idempotent : on vide puis on recharge dans une seule transaction, et le hash du fichier est journalisé.

## 3. Contrat JSON des endpoints

Conventions : dates ISO 8601 sans fuseau (`2027-03-02T10:00:00`, arrondies à l'heure),
puissances suffixées `_mw`, tensions `_kv`. Erreurs au format
`{"error": {"code": "DATE_HORS_PLAGE", "message": "...", "details": {...}}}` avec le statut
HTTP adapté (404, 422).

**Élément consignable** (réutilisé partout) :

```json
{"type": "ligne" | "disjoncteur_ligne" | "jeu_de_barres" | "disjoncteur_transfo", "id": "Poste11-Poste21_A"}
```
Pour `ligne` et `disjoncteur_ligne`, `id` est une ligne ; pour les deux autres, c'est un poste.

| Endpoint | Entrée | Sortie (résumé) |
|----------|--------|-----------------|
| `GET /config/ui` | – | `{states: {disponible: {label, color}, ...}, secours_status: {...}, alert_levels: {...}, thresholds: {...}}` |
| `GET /network` | – | GeoJSON `FeatureCollection` : Point par poste (`id, is_source, coord_approx, has_conso`), LineString par circuit (`id, poste_a, poste_b, circuit, liaison, tension_kv, offset_index` pour écarter visuellement `_A`/`_B`) |
| `GET /network/state?datetime=` | date-heure | `{datetime, source: "histo"\|"prev", lignes: [{id, etat, origine: "serie"\|"evenement"\|"fictif", transit_mw\|null, contraintes: [{numero, texte}]}], postes: [{id, alimente}]}` |
| `GET /timeline/range` | – | `{histo: {debut, fin, pas: "PT1H"}, prev: {debut, fin, pas}}` |
| `GET /events?from=&to=` | intervalle | `{evenements: [{id, ligne_id, debut, fin, duree_h, coherent}], chevauchements: [{debut, fin, lignes: [...], risque_n1: bool}]}` |
| `POST /simulation` | `{datetime, consignations: [Element]}` | `{etat: <state>, n1: <AnalyseN1>, secours: [<Secours>], alertes: [<Alerte>]}` |
| `POST /simulation/second-loss` | `{datetime, consignations, perte: Element}` | même forme, l'analyse portant sur la situation après la perte |
| `POST /compare` | `{a: {datetime, consignations}, b: {...}}` | `{lignes_changees: [{id, etat_a, etat_b}], postes_changes: [...], alertes_nouvelles: [...], alertes_levees: [...]}` |
| `POST /reports` | `{type: "passe"\|"futur"\|"simulation", datetime, consignations, formats: [...], map_png_base64?: str}` | `{fichiers: [{format, url, taille_octets}], avertissements: ["pdf indisponible : LibreOffice absent"]}` + `GET /reports/{nom}` pour le téléchargement |
| `POST /snapshots` | `{datetime, consignations?, label?, auteur?}` | `{id, label, date_heure, auteur}` |
| `GET /snapshots` | `?limite=100` | `[{id, label, date_heure, auteur, cree_le}]` |
| `GET /snapshots/{id}` | – | `{id, label, date_heure, auteur, cree_le, consignations, etat}` |
| `DELETE /snapshots/{id}` | – | `{status: "supprime"}` |
| `POST /snapshots/compare` | `{id_a, id_b}` | `{a, b, resume, lignes_changees, postes_changes, alertes_nouvelles, alertes_levees, secours_changes, spof}` |
| `POST /snapshots/compare/export` | `{id_a, id_b, format: "json"\|"csv"\|"xlsx"\|"html"\|"docx"\|"pdf"}` | fichier téléchargeable |

**AnalyseN1**
```json
{
  "elements_indisponibles": [Element],
  "postes_non_alimentes": ["Poste28"],
  "pertes_simulees": [{"element": Element, "postes_perdus": ["Poste39"], "mw_perdus": 7.1}],
  "points_uniques_defaillance": [{"liaison": "Poste39-Poste45", "circuits_restants": 1, "postes_dependants": ["Poste39"]}],
  "chemins": [{"poste": "Poste30", "chemins_disjoints": 1, "niveau": "fragile"}]
}
```

**Alerte** (explicable)
```json
{
  "id": "N1-Poste24-Poste34",
  "niveau": "critique" | "majeur" | "info",
  "cause": {"consignations": [Element], "perte_simulee": Element},
  "postes_touches": [{"id": "...", "conso_mw": 20.0, "reprise_mw": 15.0, "deficit_mw": 5.0, "secours": "partiel"}],
  "contraintes": [{"ligne_id": "...", "numero": 2, "texte": "..."}],
  "message": "Si Poste17-Poste20 est perdu pendant la consignation de ..., Poste20 perd son alimentation (déficit de reprise 5 MW)."
}
```

## 4. Points risqués

1. **Postes sources inconnus (H1)** : tout le N-1 en dépend. Sans liste fiable, l'alerte
   « perte d'alimentation » n'est qu'une perte de connexité vers un choix arbitraire. Liste à
   obtenir des coachs en priorité.
2. **Anonymisation** : le fichier source contenait un nom réel, corrigé via
   `config/config.local.yaml` (non versionné). Les fichiers Excel et la config locale sont
   exclus par `.gitignore` : à vérifier avant chaque commit de données de démo.
3. **Cas de référence (H3)** : il dépend des identifiants anonymisés que les coachs doivent
   fournir. Sans eux, la démo ne montrera pas l'exemple de la notice.
4. **Excel source** : non versionné par prudence. Prévoir un jeu de démo dérivé
   (`make_demo_dataset.py`) pour que le dépôt reste utilisable par le jury.
5. **Contrat avec le frontend** : à figer tôt avec l'équipe React (GeoJSON, schéma `Element`).
   FastAPI publie l'OpenAPI sur `/docs` : c'est la référence partagée.
6. **PDF** : dépend de LibreOffice sur la machine de démo. Prévoir un repli vers HTML imprimable.
7. **Performance** : le N-1 exhaustif fait environ 48 lignes + 37 nœuds simulations × BFS sur 37 nœuds,
   soit moins de 10 ms. Aucun risque, y compris pour la timeline.
