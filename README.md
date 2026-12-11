# Réseau HTB Corse : visualisation et analyse N-1 (hackathon EDF 2026)

Prototype **pédagogique** : il visualise le réseau HTB 90 kV corse, simule des consignations
et détecte les risques N-1. Les données sont anonymisées. Le prototype ne doit pas guider de
manœuvres réelles.

## Structure du dépôt

```
Hackathon_2026/
├── backend/    API FastAPI + analyse réseau (Python)  → backend/README.md
└── frontend/   application web React + deck.gl        → frontend/README.md
```

Le frontend consomme l'API du backend en HTTP. Le contrat d'API est décrit dans
[backend/docs/conception.md](backend/docs/conception.md), puis exposé par FastAPI sur `/openapi.json`.

## Démarrage rapide

```bash
# Terminal 1 — backend (http://localhost:8000, documentation de l'API sur /docs)
cd backend
uv sync
uv run python scripts/init_db.py
uv run python scripts/import_data.py           # Excel des coachs dans data/raw/ (sinon : --demo)
uv run uvicorn backend.app.main:app --reload --port 8000

# Terminal 2 — frontend (http://localhost:5173)
cd frontend && npm install && cp .env.example .env.local && npm run dev
```

Le frontend interroge toujours le backend (il n'y a plus de mode mock) : lancer les deux
terminaux. L'URL du backend est `VITE_API_URL` dans `frontend/.env.local` (défaut :
`http://localhost:8000`) ; après toute modification de ce fichier, relancer `npm run dev`.

## Fonctionnalités du backend

- État du réseau à une date (historique 2025, prévision 2027), consignations simulées
- Analyse N-1 topologique, secours, comparaison de situations, frise des risques, rapports
- Alertes de surcharge par flux DC avec envoi par mail ([backend/docs/alertes.md](backend/docs/alertes.md))
- Météo des 3 prochains jours, déplacement des orages, exposition du réseau
  ([backend/docs/meteo.md](backend/docs/meteo.md))
- Scénarios de catastrophe naturelle (tempête, incendie, inondation) et accès des équipes
  ([backend/docs/simulation.md](backend/docs/simulation.md))

## Organisation de l'équipe

| Branche | Rôle |
|---------|------|
| `main` | Version stable, démontrable. On y fusionne `backend` et `frontend` à chaque étape validée. |
| `backend` | Intégration du backend (2 personnes), ne modifie que `backend/`. |
| `frontend` | Intégration du frontend (2 personnes), ne modifie que `frontend/`. |

- Pour chaque tâche : créer une branche courte depuis la branche d'équipe
  (`backend/import-sqlite`, `frontend/carte`…), puis ouvrir une pull request vers celle-ci.
- Pour récupérer le travail de l'autre équipe : `git pull origin main` sur sa branche.
- Pas de push direct sur `main` hors fusion d'une étape validée.
- Avant chaque commit, `git status` ne doit lister aucun fichier `.xlsx` ni `config.local.yaml`.
  Le `.gitignore` les exclut, mais attention à `git add -f`.
