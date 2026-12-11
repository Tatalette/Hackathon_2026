# Backend — Réseau HTB Corse : visualisation et analyse N-1 (hackathon EDF 2026)

Prototype **pédagogique** : il visualise le réseau HTB 90 kV corse, simule des consignations
et détecte les risques N-1. Les données sont anonymisées. Le prototype ne doit pas guider de
manœuvres réelles.

API FastAPI et moteur d'analyse, consommés par le frontend (`../frontend`). Le contrat d'API est
décrit dans [docs/conception.md](docs/conception.md) et publié par FastAPI sur `/docs`.

> Sur `main`, toutes les commandes ci-dessous se lancent **depuis le dossier `backend/`**
> (`cd backend`). Le paquet Python s'appelle lui aussi `backend` (`backend/backend/`).

## Installation du backend

Prérequis : Python 3.11+ et [uv](https://docs.astral.sh/uv/).

```bash
uv sync                      # crée .venv et installe les dépendances
```

### Données (non versionnées)

Le fichier Excel des coachs contient des données qui ne doivent pas être publiées. Il n'est
donc pas dans le dépôt.

1. Déposer `reseau_et_contraintes_reference.xlsx` dans `data/raw/`.
2. Copier `config/config.local.example.yaml` en `config/config.local.yaml` et y reporter les
   corrections de noms communiquées par les coachs. Demander la valeur à l'équipe backend :
   elle ne circule pas par Git.

### Exploration des données (étape 1)

```bash
uv run python scripts/explore_data.py
```

Le script produit [docs/exploration_donnees.md](docs/exploration_donnees.md) : structure de
chaque feuille et liste des anomalies. Les points ouverts sont suivis dans
[docs/hypotheses.md](docs/hypotheses.md).

### Import des données et lancement de l'API (étape 2)

```bash
uv run python scripts/import_data.py                   # Excel -> data/htb.db (~10 s)
# sans l'Excel des coachs : uv run python scripts/import_data.py --demo  (jeu anonymisé versionné)
uv run uvicorn backend.app.main:app --reload           # http://localhost:8000
```

- Documentation interactive de l'API (contrat avec le frontend) : http://localhost:8000/docs
- Tests : `uv run pytest` (réseau jouet, aucun fichier Excel nécessaire)
- Qualité : `uv run ruff check .`
- Sécurité : définir `HTB_API_KEY` pour exiger l'en-tête `X-API-Key` ; origines CORS dans `config/config.yaml`.
- Rapports PDF : nécessitent LibreOffice (`soffice`) ; sinon utiliser le format HTML imprimable.

### Base de données

Détails dans [docs/base_de_donnees.md](docs/base_de_donnees.md).

| Besoin | Commande |
|---|---|
| Créer / mettre à jour le schéma (migrations) | `uv run python scripts/init_db.py` |
| Ajouter une consignation à la main | `uv run python scripts/consignations.py ajouter --ligne ... --debut ... --fin ...` |
| Corriger une table dans Excel | `scripts/export_csv.py` puis `scripts/import_csv.py` |
| Régénérer le jeu de démo anonymisé | `uv run python scripts/make_demo_dataset.py` |
| Générer le réseau HTA fictif (tensions calculées, une ligne par commune ; après `import_communes.py`) | `uv run python scripts/generate_hta.py` |
| Importer les communes de Corse (geo.api.gouv.fr) | `uv run python scripts/import_communes.py` (hors ligne : `--fichier`) |

### Endpoints

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/config/ui` | Libellés et couleurs (états, secours, alertes) |
| GET | `/network` | Postes et lignes en GeoJSON |
| GET | `/network/state?datetime=` | État des lignes et des postes à une date-heure |
| POST | `/network/charges` | Charge de chaque ligne (flux DC, réseau réel ou simulé) et déclenchements en cascade des lignes en surcharge critique |
| GET | `/timeline/range` | Périodes couvertes (historique 2025, prévision 2027) |
| GET | `/communes?population_min=&departement=` | Communes de Corse en GeoJSON (point = mairie) |
| GET | `/communes/recherche?q=` | Recherche de commune par nom (sans accents) ou code postal |
| GET | `/communes/{code_insee}` | Une commune (ex. `2A004`) |
| GET | `/hta/departs/{depart_id}/tensions?datetime=` | Réseau HTA fictif : tension et charge de chaque tronçon d'un départ (calculées) |
| POST | `/hta/contingence` | Perte d'un tronçon HTA : clients coupés, reprise par bouclage, tensions et courants avant/après |
| GET | `/hta/n1?datetime=&depart_id=` | Perte de chaque tronçon d'un départ (ou `poste_hta_id=`), du plus grave au moins grave |
| GET | `/timeline/risks?source=prev` | Frise : risques N-1 créés par les indisponibilités, par segment de temps |
| GET | `/events?from=&to=` | Travaux prévus et chevauchements (avec `risque_n1`) |
| POST | `/simulation` | État + analyse N-1 + secours + alertes, avec consignations fictives |
| POST | `/simulation/second-loss` | Même analyse après une seconde perte |
| POST | `/compare` | Différences entre deux situations |
| POST | `/compare/export` | Conso alimentée heure par heure de deux états (jour, semaine ou mois) et différence, en ODS (classeur, couleurs) ou CSV ; `simulation: true` sur un état : réseau simulé `reseau` envoyé, à défaut celui enregistré, à défaut le réseau réel |
| POST | `/reports` puis GET `/reports/{nom}` | Rapport docx / html / pdf |
| POST / GET | `/scenarios`, `/scenarios/{id}` | Catastrophes simulées (tempête, incendie, inondation) |
| POST | `/alertes/run` | Surcharges et coupures (flux DC, N-1) sur une période, envoi par mail |
| GET | `/meteo/grille?source=prevision` | Météo horaire des 3 prochains jours sur une grille (affichage 2D/3D) |
| GET | `/meteo/trajectoires?source=prevision` | Déplacement des orages et vents violents (GeoJSON) |
| POST | `/meteo/alertes` | Postes et lignes exposés (orage, vent violent) et conséquences de leur perte |
| GET | `/meteo/impact?source=prevision&datetime=…` | Ouvrages HTB et HTA menacés à cette heure : probabilité de déclenchement, clients sans courant |
| GET | `/meteo/impact/chronologie?source=prevision` | Déclenchements et clients sans courant attendus, heure par heure |

### Alertes de surcharge par mail

Détails dans [docs/alertes.md](docs/alertes.md) (méthode, données fictives, limites).

```bash
uv run python scripts/generate_line_params.py       # réactances et capacités FICTIVES (déjà versionnées)
docker compose up -d mailpit                         # faux serveur mail, boîte de réception : http://localhost:8025
uv run python scripts/run_alertes.py --debut 2027-06-15T08:00 --horizon 24 --consigne ligne:Poste24-Poste34 --mail
```

Sans serveur SMTP joignable, le mail est écrit dans `output/mails/*.eml`.

### Météo et exposition du réseau

Détails dans [docs/meteo.md](docs/meteo.md). Prévisions Open-Meteo (gratuit, sans clé) : seule une
grille régulière est envoyée, jamais la position des postes. Les heures de m-3 à j+5 sont
conservées dans `data/meteo.db`, tenue à jour par l'API (tâche de fond horaire). `source=scenario`
simule un orage fictif qui traverse l'île (démo).

```bash
curl "localhost:8000/meteo/plage"
curl "localhost:8000/meteo/grille?variables=wind_gusts_10m&debut=2026-10-20T00:00:00&fin=2026-10-22T23:00:00"
curl "localhost:8000/meteo/trajectoires?source=scenario"
curl -X POST localhost:8000/meteo/alertes -H 'content-type: application/json' \
     -d '{"source": "prevision", "consignations": [{"type": "ligne", "id": "Poste24-Poste34"}]}'
```

### Organisation du code backend

```
backend/
  config.py          chargement config.yaml + config.local.yaml
  core/              logique métier pure (aucun import FastAPI ni SQL)
    models.py        dataclasses : Element, Poste, Ligne, AnalyseN1, Alerte...
    topology.py      noms de lignes, alias, MultiGraph, chemins disjoints (flot max)
    state.py         état du réseau à une date (séries + événements + fictifs)
    n1.py            postes non alimentés, pertes simulées, points uniques, chemins
    secours.py       conso de la semaine vs reprise de la saison
    alerts.py        alertes explicables (niveau, cause, postes, contraintes, message)
    compare.py       différences entre deux situations
    comparaison.py   tableau heure par heure de deux états (périodes, différence)
    export_tableau.py  écriture ODS (zip, sans dépendance) et CSV du tableau
    flux_dc.py       transits par flux DC (îlot par îlot)
    surcharges.py    surcharges N et N-1, filtre des fragilités permanentes, agrégation
    cascade.py       charge des lignes et déclenchements successifs par surcharge critique
    meteo.py         exposition météo des postes et lignes, suivi des cellules orageuses
    meteo_scenario.py  orage fictif de démonstration
    meteo_impact.py  conséquences réseau de la perte des ouvrages exposés
    meteo_risque.py  probabilité de déclenchement sous le vent et les orages (courbes de fragilité)
  notifications/     mailer.py : mail texte + HTML, SMTP, repli en fichier .eml
  data/              db.py (schéma), importer.py (Excel -> SQLite), repository.py (requêtes),
                     parametres_lignes.py (réactances, capacités), meteo_open_meteo.py (prévisions)
  app/               main.py, api/ (routes), services/ (orchestration), schemas.py, errors.py
  reports/           map_render.py (carte matplotlib), builders/ (docx, html)
```

## Organisation de l'équipe

| Branche | Rôle |
|---------|------|
| `main` | Version stable, démontrable. On y fusionne `backend` et `frontend` quand ils sont validés. |
| `backend` | Intégration du backend (2 personnes). |
| `frontend` | Intégration du frontend (2 personnes). |

Pour chaque tâche : créer une branche courte depuis la branche d'équipe
(`backend/import-sqlite`, `frontend/carte`…), puis ouvrir une pull request vers celle-ci.
Pas de push direct sur `main`.

Avant chaque commit, `git status` ne doit lister aucun fichier `.xlsx` ni `config.local.yaml`.
Le `.gitignore` les exclut, mais attention à `git add -f`.

## Documentation

- [docs/conception.md](docs/conception.md) : arborescence, schéma SQLite, contrat de l'API, points risqués
- [docs/hypotheses.md](docs/hypotheses.md) : hypothèses et points à valider avec EDF
- [docs/exploration_donnees.md](docs/exploration_donnees.md) : rapport généré par l'étape 1
- [docs/base_de_donnees.md](docs/base_de_donnees.md) : les 3 bases, vues SQL, modification des données, jeu de démo
- [docs/simulation.md](docs/simulation.md) : catastrophes naturelles, circulation (contrat pour le chat du front)
- [docs/architecture.md](docs/architecture.md) : schéma d'architecture et algorithme N-1
- [docs/limites.md](docs/limites.md) : limites du prototype
- [docs/alertes.md](docs/alertes.md) : alertes de surcharge (flux DC, N-1, mail), données fictives
- [docs/meteo.md](docs/meteo.md) : météo, déplacement des orages, exposition du réseau, scénario de démo
