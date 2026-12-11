# Reseau HTB Corse : visualisation et analyse N-1 (hackathon EDF 2026)

Prototype **pedagogique** : il visualise le reseau HTB 90 kV corse, simule des consignations
et detecte les risques N-1. Les donnees sont anonymisees. Le prototype ne doit pas guider de
manoeuvres reelles.

## Structure du depot

```
Hackathon_2026/
├── backend/           API FastAPI + analyse reseau (Python)
├── frontend/          Application web React + deck.gl (TypeScript)
├── config.env         Variables d'environnement (a copier en .env)
└── setup.sh / setup.ps1   Scripts d'installation automatique
```

Le frontend consomme l'API du backend en HTTP. Le contrat d'API est decrit dans
[backend/docs/conception.md](backend/docs/conception.md), puis expose par FastAPI sur `/openapi.json`.

---

## Installation rapide

### Prerequis

| Outil | Version | Installation |
|-------|---------|--------------|
| Python | >= 3.11 | [python.org](https://www.python.org/downloads/) |
| Node.js | >= 18 | [nodejs.org](https://nodejs.org/) |
| uv | >= 0.4 | `pip install uv` ou `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| Git | >= 2 | [git-scm.com](https://git-scm.com/) |

### Linux / macOS

```bash
git clone https://github.com/Tatalette/Hackathon_2026.git
cd Hackathon_2026
chmod +x setup.sh
./setup.sh
```

### Windows (Git Bash ou PowerShell)

```powershell
git clone https://github.com/Tatalette/Hackathon_2026.git
cd Hackathon_2026
powershell -ExecutionPolicy Bypass -File setup.ps1
```

### Demarrage manuel (si les scripts ne conviennent pas)

```bash
# Terminal 1 — backend (http://127.0.0.1:8000, documentation sur /docs)
cd backend
uv sync
uv run python scripts/init_db.py
uv run python scripts/import_data.py --demo    # donnees de demonstration
uv run uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — frontend (http://127.0.0.1:5173)
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

---

## Chatbot Courant : choix du modele d'IA

Le chatbot fonctionne dans **trois modes** (du plus simple au plus avance) :

### Mode 1 : mots-cles (par defaut, aucune IA)

Aucune installation supplementaire. Le chatbot detecte les intentions par expressions regulieres.

```env
# frontend/.env.local
VITE_COURANT_MOTEUR=mots-cles
```

### Mode 2 : LLM local avec Ollama (gratuit, hors ligne)

Installer [Ollama](https://ollama.com/) puis telecharger un modele :

```bash
# Choisir UN modele parmi :
ollama pull mistral          # Mistral 7B  — bon equilibre qualite/vitesse
ollama pull mistral-nemo     # Mistral 8B  — plus recent
ollama pull qwen2.5:8b       # Qwen 2.5 8B — bonne comprehension du francais
```

Configurer le backend pour utiliser Ollama :

```env
# Variables d'environnement du backend (ou dans config.env)
COURANT_LLM_ACTIF=true
COURANT_LLM_BACKEND=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
COURANT_LLM_MODELE=mistral          # ou mistral-nemo, qwen2.5:8b
```

```env
# frontend/.env.local
VITE_COURANT_MOTEUR=serveur
```

Puis relancer le backend et le frontend.

### Mode 3 : API cloud (Anthropic Claude)

```env
# Variables d'environnement du backend
COURANT_LLM_ACTIF=true
ANTHROPIC_API_KEY=sk-ant-...        # cle API (jamais dans le frontend)
COURANT_LLM_MODELE=claude-opus-5-5  # ou claude-sonnet-5-5
```

```bash
cd backend && uv add anthropic
```

```env
# frontend/.env.local
VITE_COURANT_MOTEUR=serveur
```

---

## Connecter le chatbot a un serveur MCP

Si aucun LLM local n'est utilise, le chatbot peut etre relie a un serveur MCP
(Model Context Protocol) qui expose une IA.

### 1. Creer le fichier de configuration MCP

```json
// backend/config/mcp.json
{
  "mcpServers": {
    "courant-llm": {
      "url": "http://ADRESSE_DU_SERVEUR_MCP:PORT/sse",
      "transport": "sse"
    }
  }
}
```

### 2. Modifier le service courant pour appeler le MCP

Dans `backend/backend/app/services/courant.py`, remplacer l'appel Anthropic
par un appel HTTP vers le serveur MCP :

```python
import httpx
import json

MCP_URL = os.environ.get("MCP_SERVER_URL", "http://127.0.0.1:3001")

async def appeler_mcp(question: str, contexte: dict) -> dict:
    """Envoie la question au serveur MCP et recupere la reponse."""
    async with httpx.AsyncClient(timeout=30) as client:
        payload = {
            "method": "tools/call",
            "params": {
                "name": "courant_ask",
                "arguments": {
                    "question": question,
                    "contexte": json.dumps(contexte, ensure_ascii=False)
                }
            }
        }
        resp = await client.post(f"{MCP_URL}/message", json=payload)
        resp.raise_for_status()
        return resp.json()
```

### 3. Variables d'environnement

```env
COURANT_LLM_ACTIF=true
COURANT_LLM_BACKEND=mcp
MCP_SERVER_URL=http://127.0.0.1:3001
```

---

## Changer le backend de base de donnees

Le projet utilise SQLite par defaut. Pour passer a MariaDB ou PostgreSQL avec Docker :

### Option A : PostgreSQL

```yaml
# backend/docker-compose.yml — ajouter ce service
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: htb_corse
      POSTGRES_USER: htb
      POSTGRES_PASSWORD: htb_secret
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data

volumes:
  pgdata:
```

### Option B : MariaDB

```yaml
services:
  mariadb:
    image: mariadb:11
    environment:
      MARIADB_DATABASE: htb_corse
      MARIADB_USER: htb
      MARIADB_PASSWORD: htb_secret
      MARIADB_ROOT_PASSWORD: root_secret
    ports:
      - "3306:3306"
    volumes:
      - mariadata:/var/lib/mysql

volumes:
  mariadata:
```

### Modifier la connexion dans le backend

```bash
# Installer le driver
cd backend
uv add sqlalchemy psycopg2-binary   # PostgreSQL
# ou
uv add sqlalchemy pymysql           # MariaDB
```

Dans `backend/config/config.local.yaml` :

```yaml
paths:
  # Remplacer le chemin SQLite par une URL de connexion
  database: "postgresql://htb:htb_secret@127.0.0.1:5432/htb_corse"
  # ou
  database: "mysql+pymysql://htb:htb_secret@127.0.0.1:3306/htb_corse"
```

### Creer des routes pour un autre serveur

Pour relier le backend a un service externe (autre API, base distante) :

```python
# backend/backend/app/api/externe.py
from fastapi import APIRouter
import httpx

router = APIRouter(prefix="/externe", tags=["externe"])

SERVEUR_EXTERNE = "http://ADRESSE:PORT"

@router.get("/donnees")
async def proxy_donnees():
    """Relais vers un serveur externe."""
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(f"{SERVEUR_EXTERNE}/api/donnees")
        resp.raise_for_status()
        return resp.json()

@router.post("/envoyer")
async def envoyer_donnees(payload: dict):
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.post(f"{SERVEUR_EXTERNE}/api/recevoir", json=payload)
        resp.raise_for_status()
        return resp.json()
```

Puis enregistrer le module dans `backend/backend/app/main.py` :

```python
from .api import externe  # ajouter a la liste des imports
# dans la boucle des routers, ajouter :
for module in (network, timeline, ..., externe):
    app.include_router(module.router)
```

---

## Format des donnees

Toutes les donnees (sauf la meteo, geree automatiquement par Open-Meteo)
peuvent etre remplacees. Voici la structure attendue.

### Reseau electrique (`htb.db`)

**Table `poste`** — les noeuds du reseau

| Colonne | Type | Description |
|---------|------|-------------|
| `id` | TEXT | Identifiant unique (ex: `Poste01`) |
| `lat` | REAL | Latitude WGS84 |
| `lon` | REAL | Longitude WGS84 |
| `coord_approx` | INTEGER | 1 si coordonnees approximatives |
| `is_source` | INTEGER | 1 si poste d'injection (production, interconnexion) |

**Table `ligne`** — les aretes du reseau

| Colonne | Type | Description |
|---------|------|-------------|
| `id` | TEXT | Identifiant unique (ex: `Poste01-Poste02`) |
| `poste_a` | TEXT | FK vers `poste.id` (extremite A) |
| `poste_b` | TEXT | FK vers `poste.id` (extremite B) |
| `circuit` | TEXT | Numero de circuit (ex: `1`, `2`) |
| `liaison` | TEXT | Nom de la liaison (groupe de circuits) |
| `tension_kv` | INTEGER | Tension nominale (90, 150, 200) |

**Table `dispo`** — disponibilite des lignes dans le temps

| Colonne | Type | Description |
|---------|------|-------------|
| `ts` | TEXT | Horodatage ISO 8601 (ex: `2025-03-10T18:00`) |
| `ligne_id` | TEXT | FK vers `ligne.id` |
| `source` | TEXT | `histo` ou `prev` |
| `valeur` | INTEGER | 1 = disponible, 0 = indisponible |

**Table `evenement`** — evenements planifies (travaux, indisponibilites)

| Colonne | Type | Description |
|---------|------|-------------|
| `id` | INTEGER | Cle primaire |
| `ligne_id` | TEXT | FK vers `ligne.id` |
| `debut` | TEXT | ISO 8601 |
| `fin` | TEXT | ISO 8601 |
| `duree_h` | INTEGER | Duree en heures |

**Table `transit`** — puissance transitee (MW)

| Colonne | Type | Description |
|---------|------|-------------|
| `ts` | TEXT | Horodatage ISO 8601 |
| `ligne_id` | TEXT | FK vers `ligne.id` |
| `mw` | REAL | Puissance en megawatts |

**Table `conso_semaine`** — consommation hebdomadaire par poste

| Colonne | Type | Description |
|---------|------|-------------|
| `poste_id` | TEXT | FK vers `poste.id` |
| `semaine` | INTEGER | Semaine ISO (1-53) |
| `mw` | REAL | Pointe de consommation (MW) |

**Table `limite_reprise`** — capacite de reprise (secours)

| Colonne | Type | Description |
|---------|------|-------------|
| `poste_id` | TEXT | FK vers `poste.id` |
| `saison` | TEXT | `hiver` ou `ete` |
| `mw` | REAL | Puissance maximale de reprise |

### Import des donnees

Deux methodes :

```bash
# Depuis un fichier Excel (format specifie dans config/config.yaml > excel)
uv run python scripts/import_data.py

# Depuis des fichiers CSV (un par table)
uv run python scripts/import_data.py --csv data/csv/
```

Le format CSV attendu est un fichier par table, avec les colonnes ci-dessus
et l'en-tete en premiere ligne. Encodage : UTF-8, separateur : virgule.

### Format GeoJSON du reseau (GET /network)

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "Point",
        "coordinates": [9.15, 42.30]
      },
      "properties": {
        "id": "Poste01",
        "kind": "station",
        "is_source": false
      }
    },
    {
      "type": "Feature",
      "geometry": {
        "type": "LineString",
        "coordinates": [[9.15, 42.30], [9.45, 42.70]]
      },
      "properties": {
        "id": "Poste01-Poste02",
        "kind": "line",
        "tension_kv": 90,
        "circuit": "1",
        "liaison": "Poste01-Poste02"
      }
    }
  ]
}
```

### Etat du reseau a une date (GET /network/state?datetime=...)

```json
{
  "datetime": "2025-03-10T18:00",
  "source": "histo",
  "lignes": [
    {
      "id": "Poste01-Poste02",
      "etat": "disponible",
      "transit_mw": 12.5,
      "origine": "timeline"
    }
  ]
}
```

Les valeurs de `etat` : `disponible`, `indisponible`, `consigne`, `special`, `fictif`.

### Configuration (`config/config.yaml`)

Toute la configuration du backend se fait dans ce fichier (chemins, seuils,
couleurs, postes sources, etc.). Les valeurs locales vont dans
`config/config.local.yaml` (non versionne, fusionne par-dessus).

---

## Fonctionnalites

### Backend (API REST)

| Route | Methode | Description |
|-------|---------|-------------|
| `/network` | GET | Reseau GeoJSON (postes + lignes) |
| `/network/state` | GET | Etat du reseau a une date |
| `/network/charges` | POST | Transits recalcules par flux DC |
| `/timeline/range` | GET | Plage de dates disponibles |
| `/timeline/risks` | GET | Frise des risques N-1 |
| `/consignations` | GET/POST/DELETE | Consignations simulees |
| `/simulation/reseau` | GET/PUT/DELETE | Reseau du mode simulation |
| `/scenarios` | GET/POST | Scenarios de catastrophe |
| `/courant/spec` | POST | Chatbot (moteur LLM) |
| `/courant/ask` | POST | Chatbot enrichi par la base |
| `/meteo/*` | GET | Previsions et impact meteo |
| `/alertes/run` | POST | Calcul des alertes de surcharge |
| `/reports` | POST | Generation de rapports (DOCX, HTML) |
| `/compare` | POST | Comparaison de situations |
| `/snapshots` | GET/POST/DELETE | Instantanes du reseau |
| `/hta/*` | GET/POST | Reseau basse tension |
| `/docs` | GET | Documentation interactive (Swagger) |

### Frontend

- Carte interactive (deck.gl + MapLibre) avec modes : tension, etat, vent, charges, daltonien
- Mode simulation : ajout/suppression de postes, lignes, groupes electrogenes
- Chatbot Courant : commandes vocales et textuelles, pilotage de la carte
- Comparaison d'etats du reseau, export ODT/CSV/images
- Scenarios de catastrophe (tempete, incendie, inondation)
- Frise temporelle et timeline interactive

---

## Organisation de l'equipe

| Branche | Role |
|---------|------|
| `main` | Version stable, demontrable |
| `backend` | Integration du backend (2 personnes) |
| `frontend` | Integration du frontend (2 personnes) |
| `features` | Branche de developpement actif |
