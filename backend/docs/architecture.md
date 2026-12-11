# Architecture

```mermaid
flowchart LR
    X[Excel des coachs<br/>data/raw/ — non versionné] -->|scripts/import_data.py| I[data/importer.py<br/>alias, normalisation,<br/>contrôles]
    C[config.yaml<br/>+ config.local.yaml] --> I
    I --> DB[(SQLite<br/>data/htb.db)]
    DB --> R[data/repository.py<br/>lecture seule]
    R --> S[app/services]
    K[core/<br/>topology · state · n1<br/>secours · alerts · compare] --> S
    S --> A[app/api<br/>FastAPI + OpenAPI /docs]
    S --> RP[reports/<br/>carte matplotlib<br/>docx · html · pdf]
    A -->|JSON / GeoJSON| F[Frontend React + deck.gl]
```

Règle de dépendance : `app → services → (core, data)`. `core` ne dépend que de NetworkX et de la
bibliothèque standard : il est testable et réutilisable hors API.

## Algorithme N-1

1. Les éléments indisponibles à l'instant t viennent des séries horaires (`dispo`), complétées par
   les consignations fictives de l'utilisateur. Une indisponibilité couverte par un événement est
   affichée « consignée » ; sans événement, selon `states.serie_sans_evenement` : « consignée »
   (réglage par défaut, l'historique n'ayant pas de planning) ou « indisponible » (H4).
2. Graphe `nx.MultiGraph` des lignes en service : les circuits `_A`/`_B` sont deux arêtes, la perte
   d'un seul ne coupe pas la liaison. Un jeu de barres ouvre toutes les lignes du poste (H12).
3. Un poste est alimenté s'il est relié à un poste source (`network.source_stations`, H1).
4. Pour chaque circuit en service : on le retire et on liste les postes qui perdent leur alimentation
   (pertes simulées). Une liaison à un seul circuit restant dont la perte coupe des postes est un
   point unique de défaillance.
5. Robustesse de chaque poste : nombre de chemins arête-disjoints vers les sources, par flot maximal
   (capacité d'une liaison = nombre de circuits en service) → isolé / fragile / robuste.
6. Secours de chaque poste coupé : consommation de la semaine ISO comparée à la reprise de la saison
   → total, partiel (déficit en MW), nul ou inconnu (H8, H9, H11).
7. Alertes : niveau critique (secours nul ou partiel), majeur (reprise inconnue), info (secours
   total). Chaque perte est comparée au réseau complet à la même date : si elle coupe des postes en
   plus, l'alerte est marquée `due_aux_consignations`.

**Frise des risques** (`/timeline/risks`) : le réseau ne change qu'aux changements de disponibilité
et la consommation qu'à chaque semaine. Les 8 760 heures d'une année se regroupent en quelques
dizaines de segments homogènes, analysés une seule fois chacun (~1,5 s pour l'année 2027).

## Extensions par rapport à docs/conception.md

- `GET /timeline/risks` et `GET /health` (nouvelles routes).
- Champ `due_aux_consignations` dans chaque alerte.
