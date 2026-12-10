# Backend — Réseau HTB Corse (hackathon EDF 2026)

API FastAPI et moteur d'analyse (graphe NetworkX, analyse N-1, secours, rapports).
Toutes les commandes ci-dessous se lancent **depuis le dossier `backend/`**.

## Installation

Prérequis : Python 3.11+ et [uv](https://docs.astral.sh/uv/).

```bash
cd backend
uv sync                      # crée .venv et installe les dépendances
```

## Données (non versionnées)

Le fichier Excel des coachs contient des données qui ne doivent pas être publiées. Il n'est
donc pas dans le dépôt.

1. Déposer `reseau_et_contraintes_reference.xlsx` dans `backend/data/raw/`.
2. Copier `config/config.local.example.yaml` en `config/config.local.yaml` et y reporter les
   corrections de noms communiquées par les coachs. Demander la valeur à l'équipe backend :
   elle ne circule pas par Git.

## Exploration des données (étape 1)

```bash
uv run python scripts/explore_data.py
```

Le script produit [docs/exploration_donnees.md](docs/exploration_donnees.md) : structure de
chaque feuille et liste des anomalies. Les points ouverts sont suivis dans
[docs/hypotheses.md](docs/hypotheses.md).

## Documentation

- [docs/conception.md](docs/conception.md) : arborescence, schéma SQLite, contrat de l'API, points risqués
- [docs/hypotheses.md](docs/hypotheses.md) : hypothèses et points à valider avec EDF
- [docs/exploration_donnees.md](docs/exploration_donnees.md) : rapport généré par l'étape 1
