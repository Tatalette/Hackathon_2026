# Frontend — Réseau HTB Corse (hackathon EDF 2026)

Application web pédagogique pour visualiser le réseau HTB 90 kV de Corse (36 postes, 48 circuits),
simuler des consignations et afficher les risques N-1. **Le front n'implémente aucune analyse
réseau** : il affiche et pilote, tous les calculs sont faits par le backend FastAPI (branche `backend`).

> Prototype pédagogique — données anonymisées — ne pas utiliser pour des manœuvres réelles.

## Installation et lancement

Prérequis : Node.js ≥ 20, et le backend lancé (`http://localhost:8000` par défaut) : il n'y a
plus de mode mock, l'interface interroge toujours le vrai backend.

```bash
npm install
cp .env.example .env.local   # puis ajuster si besoin ; relancer npm run dev après modification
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
| `VITE_DEM_TILES_URL` | tuiles Terrarium AWS      | tuiles d'altitude du relief ; si injoignables, repli sur le fond hors ligne |
| `VITE_COURANT_MOTEUR`  | `mots-cles`             | Courant : `mots-cles` (local) ou `serveur` (`POST /courant/spec`, LLM côté backend) |

## Architecture du front

```
src/
├── main.tsx              point d'entrée : React + QueryClientProvider
├── App.tsx               mise en page (en-tête, carte plein écran, widgets flottants)
├── courant/              assistant « Courant » : panneau de questions qui pilote la carte (voir plus bas)
├── meteo/                météo sur la carte : carte météo en 2D, orages et vent animés en 3D (voir plus bas)
├── comparaison/          états de comparaison de l'en-tête et leurs exports (voir plus bas)
├── api/
│   ├── client.ts         apiRequest<T>() : URL du backend, JSON, erreurs → ApiError
│   ├── errors.ts         ApiError + message lisible
│   ├── endpoints.ts      une fonction par endpoint (aucune logique)
│   ├── queries.ts        hooks TanStack Query (cache, chargement, erreurs)
│   ├── queryClient.ts
│   └── mock/data/        jeux factices pour les tests unitaires (pas utilisés par l'application)
├── map/
│   ├── MapView.tsx       MapLibre + deck.gl (MapboxOverlay, interleaved), créée une seule fois
│   ├── basemaps/         fonds de carte : registre (index.ts), « Plan technique »,
│   │                     « Satellite naturel », repli hors ligne, MNT partagé, masque mer
│   │                     (demUploads.ts : pas de renvoi au GPU des altitudes inchangées)
│   ├── places.ts         repères publics : villes (avec population) et sommets
│   ├── etiquettes.ts     priorité des noms qui se chevauchent ; desencombrer.ts : tri à l'écran
│   ├── labelTheme.ts     couleurs des libellés selon le fond (sombre / clair)
│   ├── useDemAvailability.ts  teste une fois si les tuiles de relief répondent
│   ├── terrain/          mode 3D : lecture d'altitude dans le MNT, profil du réseau, réglages
│   ├── useNetworkLayers.ts  assemble les couches à partir des données et de l'état d'interface
│   └── layers/           une couche deck.gl par fichier (lignes, postes, noms…)
├── components/           en-tête (logo EDF), panneaux repliables, légende, choix des couches,
│                         réglages du bas à gauche (Calques, 2D / 3D), messages d'état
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
- Les circuits parallèles `_A` / `_B` sont écartés à l'écran via `offset_index` (fourni par
  `GET /network`) et l'extension `PathStyleExtension` de deck.gl.

### Fonds de carte

Deux fonds au choix, dans la barre latérale, construits à partir d'un même modèle numérique de
terrain (tuiles Terrarium, AWS Open Data, sans clé) :

- **Plan technique** : mer bleu nuit, terre bleu acier ombrée, courbes de niveau et trait de côte
  blancs (calculés dans le navigateur par `maplibre-contour`) ;
- **Satellite naturel** : teintes hypsométriques (maquis, roche, sommets) et ombrage du relief,
  sans imagerie satellite.

Un « masque mer » au-dessus de l'ombrage garde la mer en aplat. Si les tuiles de relief sont
injoignables, l'application démarre sur le fond hors ligne (contour GeoJSON de la Corse).
### Vue 2D / maquette 3D

Le bouton « Maquette 3D » active le terrain MapLibre (même MNT que les fonds), incline la caméra
et autorise la rotation (clic droit + glisser ; la boussole remet le nord en haut). Un curseur règle
l'exagération du relief (×1 à ×4).

deck.gl ne sait pas poser ses couches sur le terrain de MapLibre. Au passage en 3D, le front lit
donc l'altitude dans les tuiles du MNT (`map/terrain/`) : postes et repères reçoivent leur altitude,
et chaque ligne est échantillonnée tous les 250 m pour épouser le relief. Les couches du réseau sont
dessinées au premier plan, car le maillage du terrain, simplifié selon le zoom, ne coïncide pas
exactement avec ces altitudes. Hors ligne, la 3D se limite à incliner la carte.

### Charge des lignes

En couleur « état » (par défaut), une ligne en service est colorée selon sa charge :
`POST /network/charges` recalcule les transits par flux DC (paramètres électriques fictifs du
backend) avec les lignes hors service à la date de la timeline, ou celles coupées, ajoutées ou
supprimées en mode simulation. Jaune sous 50 % de la capacité, puis dégradé orange → rouge
jusqu'à 100 % (couleurs « en service », « spécial », « indisponible » de `GET /config/ui`, donc
adaptées au mode daltonien). À 100 % et plus, la ligne est déclenchée : elle passe hors service
(origine « surcharge ») et les transits sont recalculés sans elle, en cascade ; les postes ainsi
isolés deviennent non alimentés. L'infobulle donne la charge (`charge 72 % (25,1 / 35 MW)`).
Calcul pur dans `utils/charges.ts`.

### Météo

Le bouton **Météo**, au-dessus de « Calques » en bas à gauche, affiche ou masque la météo du
backend (`GET /meteo/grille`, toutes les variables) sur la carte : éclairé quand elle est affichée,
assombri sinon. La carte montre l'heure courante, prise dans la prévision Open-Meteo que le
backend enregistre de m-3 à j+5 (`GET /meteo/plage`) ; la grille est chargée par fenêtre de trois
jours (veille, jour et lendemain). Entre deux heures, les valeurs sont interpolées (direction du
vent sur le cercle, code temps à l'heure la plus proche) et les orages, suivis d'une heure à
l'autre, glissent au lieu de sauter ; un orage qui naît ou se dissipe apparaît ou s'efface en fondu.

Météo affichée, le bouton **Orage (démo)** à droite de « Météo » passe au scénario d'orage fictif
du backend (`source=scenario`). L'orage suit l'heure de la timeline : à 19 h (quel que soit le
jour), il est à sa position de 19 h (scénario de 17 h au lendemain 11 h, orage de 17 h à minuit).
Il avance avec Précédent / Suivant et la lecture, et les ouvrages menacés apparaissent sur son
passage. Recliquer revient à la prévision.

- **2D, façon carte météo** : une icône par zone d'environ 30 km sur l'île, seulement pour
  l'orage et le vent violent (rien par temps calme), avec la rafale en km/h écrite en blanc, sans
  fond, à côté quand elle dépasse la vigilance. Les règles d'orage sont celles du backend (code
  WMO 95-99, ou CAPE forte avec pluie) ; les seuils viennent de `GET /config/ui`.
- **3D, animée** (deck.gl seul, 30 images/s) : un nuage d'orage simple sur chaque cellule d'orage,
  fait de « bouffées » floues toujours face à la caméra (base sombre, sommet un peu plus clair).
  Il est rond, sombre et moitié moins grand que la cellule ; il est dessiné sous le réseau, si
  bien que postes et lignes restent visibles par-dessus. Chaque éclair part d'un point tiré au hasard dans le nuage et descend
  au sol avec deux ramifications ; pendant le flash, il éclaire le nuage autour de son point de
  départ, un halo de lumière entoure le nuage et le sol s'illumine à l'impact. Le vent est
  dessiné par de **fines lignes grises animées**, seulement là où il est violent (rafales au-delà
  du seuil de vigilance, 70 km/h) : chaque ligne est la trace d'une particule portée par le vent,
  qui suit le relief et s'estompe derrière elle (`TripsLayer`) ; plus le vent est fort, plus la ligne
  est longue et marquée. Quand le vent est violent, la rafale flotte en blanc au-dessus du sol.
  L'altitude du sol est lue une fois sur les tuiles du MNT de la carte, aux nœuds de la grille
  météo.
- **Panneaux danger** (2D et 3D) : un panneau près des lignes et postes HTB où la rafale atteint
  le seuil de vigilance en un point du tracé (lignes échantillonnées tous les kilomètres, circuits
  A et B d'une même liaison confondus). Les ouvrages menacés à moins de 15 km les uns des autres
  partagent un panneau, posé au point le plus exposé et libellé par l'ouvrage le plus exposé
  (« +2 » s'il y en a d'autres). Sa couleur suit la rafale de l'ouvrage le plus exposé : jaune de
  70 à 90 km/h, orange de 90 à 110 km/h, rouge au-delà de 110 km/h ; ses traits et ses cibles
  prennent la même couleur. En 2D, une cible marque chaque ouvrage menacé ; en 3D, le panneau
  flotte au-dessus du sol et des traits le relient aux ouvrages, dont la cible bat doucement. Le calcul suit le temps continu de la météo : les panneaux apparaissent et
  disparaissent avec le vent.

La précision des données reste celle de la grille du backend (0,1°, environ 11 km). Une grille
plus fine se règle côté backend (`meteo.grille.pas_deg`), au prix de plus d'appels à Open-Meteo
(chaque point compte comme un appel, 10 000 par jour en accès gratuit).

Les calculs (icônes, cellules, vent en un point, géométrie 3D, ouvrages menacés) sont des
fonctions pures testées dans `meteo/meteo.test.ts`.

### Assistant Courant

Panneau à droite de la carte (bouton « Courant » dans l'en-tête pour l'ouvrir ou le fermer). On pose
une question en langage courant ; Courant répond en une ou deux phrases et **agit sur la carte
principale**, sans en générer d'autre :

| Question (exemples)                    | Ce que fait la carte                                                      |
|----------------------------------------|---------------------------------------------------------------------------|
| « Montre-moi le réseau haute tension » | lignes colorées par tension, liaisons SACOI / SARCO affichées, vue Corse  |
| « Et le vent de demain ? »             | lignes colorées par rafale prévue, lignes exposées mises en avant et cadrées |
| « Des lignes hors service ? »          | couleurs par état à la date de la timeline, lignes hors service cadrées   |
| « Les lignes autour d'Ajaccio »        | lignes de la zone (20 km) mises en avant et cadrées                       |

La légende de la barre latérale suit la couleur choisie. Les lignes citées dans une réponse sont
cliquables (sélection et cadrage) ; « Afficher sur la carte » réapplique une réponse plus
ancienne, « Revenir à l'état du réseau » rend la carte normale.

```
courant/
├── PanneauCourant.tsx    panneau : accueil, fil des échanges, réponses, saisie
├── Champ.tsx             zone de saisie (Entrée envoie, Maj + Entrée passe à la ligne)
├── store.ts              conversation (Zustand) ; applique l'action de chaque réponse à la carte
├── courant.css           styles du panneau (variables de styles/app.css)
└── moteur/
    ├── detection.ts      intention (réseau, vent, état, lieu) et commune citée, par mots-clés
    ├── reponses.ts       textes, liste de lignes et action sur la carte, calculés sur les données
    ├── vent.ts           prévision : GET /meteo/grille (même cache que la carte)
    ├── serveur.ts        moteur LLM via le backend (préparé, non activé)
    └── spec.ts           contrat d'une réponse
```

- **Les chiffres viennent des données, jamais d'un modèle** : réseau (`GET /network`), état
  (`GET /network/state`), rafales (`GET /meteo/grille`, maximum de la journée de demain le long de
  chaque ligne, `utils/rafales.ts`). Seuils de vigilance et critique : `GET /config/ui`.
- **Couleurs « tension » et « vent »** : `map/colorModes.ts` (le backend ne les fournit pas encore).
  SACOI et SARCO ne font pas partie de `GET /network` : tracés indicatifs dans
  `map/data/interconnexions.json`.
- **Moteur LLM préparé, non activé** : `POST /courant/spec` (backend) répond 503 tant que
  `COURANT_LLM_ACTIF` n'est pas `true`. Le LLM ne renvoie que l'intention, la commune et les
  textes ; la liste et l'action sur la carte restent calculées par le front. Pour l'activer :
  `uv add anthropic` dans `backend/`, `COURANT_LLM_ACTIF=true` et `ANTHROPIC_API_KEY` dans
  l'environnement **du backend**, puis `VITE_COURANT_MOTEUR=serveur`. Aucune clé dans le front.
- Accessibilité : fil en `role="log"` (annoncé aux lecteurs d'écran), boutons au clavier,
  animations coupées avec `prefers-reduced-motion`.

### Comparaison

Dans l'en-tête, à droite du titre : le bouton « Comparaison », une case par état (1, 2 au départ)
et « + » pour en ajouter. À partir de 10 états, les cases défilent dans une bande (flèches ‹ › ou
molette).

- **Chaque état garde sa date-heure** : cliquer sur une case l'active (case bleue) et place la
  timeline à sa date ; un état encore sans date prend celle de la timeline. Tant qu'il est
  actif, la date choisie dans la timeline est enregistrée dans cet état seulement. Recliquer sur
  la case active la désactive. Les états sont gardés au rechargement de la page.
- **Première visite** : l'état 1 est actif et prend la date de la timeline.
- **Poubelle** (à droite de « + ») : supprime l'état actif ; les suivants sont renumérotés et
  l'état précédent devient actif. Le dernier état ne peut pas être supprimé.
- **Réinitialiser** : revient aux états 1 (actif, à la date de la timeline) et 2.
- **Confirmation** : la suppression et la réinitialisation demandent confirmation. La case « Ne
  plus me demander aujourd'hui » enregistre le jour du choix (`AAAA-MM-JJ`) et `skip`, pour chaque
  action : le même jour, l'action se fait sans fenêtre ; le lendemain, la fenêtre revient.
- **État simulation** (case violette, un seul) : l'état actif au moment où l'on entre en mode
  simulation. Aller sur sa case entre en simulation, aller sur une autre case en sort ; sortir de
  la simulation par le bouton « Simulation » désactive l'état. Il porte sur le réseau simulé
  enregistré (base de simulation), avec la date de l'état pour les lignes non modifiées.
- **Exporter des images** : les deux états choisis sont affichés tour à tour, la carte de chacun
  est capturée, cadrée sur l'île (vue du dessus, nord en haut), puis les deux cartes sont collées
  côte à côte (nom et date au-dessus) dans un PNG. La vue de la carte et la timeline reviennent
  ensuite comme avant, sans modifier aucun état.
- **Exporter en ODS / CSV** : `POST /compare/export` (backend) calcule, heure par heure, la conso
  alimentée de chaque état (somme des postes alimentés, conso de la semaine × profil horaire)
  sur le jour, la semaine ou le mois à compter de la date de l'état. Colonnes : heure (plus jour
  pour la semaine, plus semaine et jour pour le mois), État 1, État 2, différence. L'ODS (classeur)
  a une feuille « Comparaison » (les nombres restent des nombres) et une feuille « Informations » ;
  la différence est sur fond rouge si elle est négative, vert si elle est positive, blanc sinon.
  Pour l'état simulation, l'image est prise en mode simulation et la conso est calculée sur le
  réseau simulé affiché, envoyé avec la demande (un poste ajouté en simulation n'a pas de conso).
  Si le mode simulation n'a jamais été modifié, ce réseau est une copie du réseau réel : un état
  simulation et un état réel peuvent donc toujours être comparés.

```
comparaison/
├── store.ts              états (Zustand, persistés) : activation, date, suppression,
│                         réinitialisation, état simulation, choix « ne plus demander »
├── export.ts             capture et assemblage des images, appel de l'export ODS / CSV
├── FenetreExport.tsx     fenêtre de choix des deux états, du format et de la période
└── FenetreConfirmation.tsx  confirmation de suppression / réinitialisation
```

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
7. 🟨 Bonus : mode 3D — vue en relief faite ; reste la `ColumnLayer` (consommation / déficit)
