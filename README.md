# Réseau HTB Corse : visualisation et analyse N-1 (hackathon EDF 2026)

Prototype **pédagogique** : il visualise le réseau HTB 90 kV corse, simule des consignations
et détecte les risques N-1. Les données sont anonymisées. Le prototype ne doit pas guider de
manœuvres réelles.

Ce dépôt contient le backend (Python, FastAPI) et le frontend (React + deck.gl), chacun
développé sur sa branche. Le frontend consomme l'API décrite dans
[docs/conception.md](docs/conception.md).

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
