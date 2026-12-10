# Frontend — Réseau HTB Corse (hackathon EDF 2026)

Application web pédagogique pour visualiser le réseau HTB 90 kV de Corse (36 postes, 48 circuits),
simuler des consignations et afficher les risques N-1. **Le front n'implémente aucune analyse
réseau** : il affiche et pilote, tous les calculs sont faits par le backend FastAPI (branche `backend`).

> Prototype pédagogique — données anonymisées — ne pas utiliser pour des manœuvres réelles.

## Installation et lancement

Prérequis : Node.js ≥ 20.

```bash
npm install
cp .env.example .env.local   # puis ajuster si besoin
npm run dev                  # http://localhost:5173
```

| Script              | Rôle                                                                 |
|---------------------|----------------------------------------------------------------------|
| `npm run dev`       | serveur de développement Vite                                         |
| `npm run build`     | vérification TypeScript puis build de production dans `dist/`         |
| `npm run typecheck` | TypeScript strict, sans build                                         |
| `npm run lint`      | ESLint                                                                |
| `npm run format`    | Prettier                                                              |
| `npm test`          | tests Vitest (utilitaires)                                            |
| `npm run gen:types` | génère `src/types/openapi.gen.ts` depuis `$VITE_API_URL/openapi.json` |

## Variables d'environnement

| Variable             | Défaut                    | Rôle                                                                 |
|----------------------|---------------------------|----------------------------------------------------------------------|
| `VITE_API_URL`       | `http://localhost:8000`   | URL du backend FastAPI, sans slash final                             |
| `VITE_USE_MOCK`      | `true` (dans l'exemple)   | `true` : réponses factices locales (`src/api/mock`), aucun backend requis |
| `VITE_MAP_STYLE_URL` | style CARTO Positron      | style MapLibre du fond ; s'il est injoignable, repli hors ligne automatique |

## Architecture du front

```
src/
├── main.tsx              point d'entrée : React + QueryClientProvider
├── App.tsx               mise en page (en-tête, barre latérale, carte, avertissement)
├── api/
│   ├── client.ts         apiRequest<T>() : URL, JSON, erreurs → ApiError, aiguillage vers le mock
│   ├── errors.ts         ApiError + message lisible
│   ├── endpoints.ts      une fonction par endpoint (aucune logique)
│   ├── queries.ts        hooks TanStack Query (cache, chargement, erreurs)
│   ├── queryClient.ts
│   └── mock/             faux backend conforme au contrat (index.ts = routeur, data/ = jeux factices)
├── map/
│   ├── MapView.tsx       MapLibre + deck.gl (MapboxOverlay, interleaved), créée une seule fois
│   ├── baseStyle.ts      choix du fond : style en ligne ou repli hors connexion
│   ├── corseOutline.ts   contour GeoJSON simplifié de la Corse (fond hors ligne)
│   ├── useNetworkLayers.ts  assemble les couches à partir des données et de l'état d'interface
│   └── layers/           une couche deck.gl par fichier (lignes, postes, noms…)
├── components/           en-tête, légende, choix des couches, messages d'état, avertissement
├── store/uiStore.ts      état d'interface (Zustand) : couches visibles, sélection, etc.
├── types/api.ts          types du contrat HTTP (puis openapi.gen.ts une fois le backend publié)
├── utils/                fonctions pures testées : couleurs, découpage du GeoJSON, emprises
└── styles/app.css
```

Principes :

- **Flux de données à sens unique** : backend → `api/` (TanStack Query) → `map/` et `components/`.
  L'état d'interface (couches visibles, sélection, date…) vit dans le store Zustand, jamais les
  données métier.
- **Aucune couleur, aucun libellé, aucun seuil en dur** : tout vient de `GET /config/ui`.
- **Une couche deck.gl = un fichier** sous `map/layers/`, sous forme de fabrique pure
  `createXxxLayer(options)` ; `useNetworkLayers` décide quoi afficher.
- **Mock et API réelle interchangeables** : même client, mêmes types ; seul `VITE_USE_MOCK` change.
- Les circuits parallèles `_A` / `_B` sont écartés à l'écran via `offset_index` (fourni par
  `GET /network`) et l'extension `PathStyleExtension` de deck.gl.

### Contrat API

Le contrat suit [`backend/docs/conception.md`](../backend/docs/conception.md). En attendant l'OpenAPI, les types sont
écrits à la main dans `src/types/api.ts`. Ajout demandé au backend : `poste_status` dans
`GET /config/ui` (couleurs des postes : alimenté / à risque N-1 / non alimenté).

### Choix de versions

- **MapLibre GL 5** (et non 6) : `@deck.gl/mapbox` 9.4 lit `map.transform`, devenu privé dans
  MapLibre 6. À réévaluer avec deck.gl 10.
- **TypeScript 5.9** : `openapi-typescript` n'accepte pas encore TypeScript 6+.

## Avancement

1. ✅ Squelette Vite, client API typé, mock, affichage des postes et lignes sur la Corse
2. ⬜ Couleurs par état, infobulles, panneau de détail
3. ⬜ Consignation au clic, simulation, alertes N-1
4. ⬜ Perte d'un second ouvrage, panneau d'alertes, secours
5. ⬜ Timeline, événements, consignation fictive, comparaison
6. ⬜ Exports PNG / CSV, rapports
7. ⬜ Bonus : mode 3D
