# Bases de données

Bases **SQLite** (des fichiers, aucune installation de serveur) :

| Fichier | Contenu | Accès de l'API | Migrations |
|---|---|---|---|
| `data/htb.db` (principale) | réseau, prévisionnel 2027, planning, contraintes, conso, consignations manuelles | lecture seule | `migrations/principale/` |
| `data/historique.db` | séries horaires 2025, 2026 (copie fictive de 2025) et transits | lecture seule | `migrations/historique/` |
| `data/simulation.db` | scénarios de catastrophe, trajets (voir [simulation.md](simulation.md)), réseau du mode simulation de l'interface | lecture **et écriture** | `migrations/simulation/` |
| `data/meteo.db` | météo horaire Open-Meteo de m-3 à j+5 (voir [meteo.md](meteo.md)) | lecture **et écriture** | `migrations/meteo/` |

Les deux premières sont reconstruites à partir de l'Excel des coachs ; elles peuvent être
**consultées en SQL** et **modifiées sans code** (CSV, consignations manuelles). La base de
simulation est créée automatiquement au premier scénario, la base météo au démarrage de l'API.

## Démarrage rapide

```bash
uv run python scripts/import_data.py            # Excel des coachs -> data/htb.db + data/historique.db
uv run python scripts/import_data.py --demo     # OU jeu de démonstration anonymisé (data/demo/)
uv run python scripts/init_db.py --statut       # migrations appliquées
```

Pour explorer la base avec une interface graphique : [DB Browser for SQLite](https://sqlitebrowser.org)
(gratuit) → *Ouvrir une base de données* → `data/htb.db`, onglet *Exécuter le SQL*.

## Schéma

```mermaid
erDiagram
    poste ||--o{ ligne : "poste_a / poste_b"
    ligne ||--o{ dispo : "série horaire 0/1"
    ligne ||--o{ transit : "MW par heure"
    ligne ||--o{ evenement : "travaux prévus"
    ligne ||--o{ contrainte : "textes"
    poste ||--o{ conso_semaine : "MW par semaine"
    poste ||--o{ limite_reprise : "MW hiver / été"
    poste ||--o{ consignation_manuelle : "jeu de barres, transfo"
    ligne ||--o{ consignation_manuelle : "ligne, disjoncteur"

    poste { text id PK  real lat  real lon  int coord_approx  int is_source }
    ligne { text id PK  text poste_a FK  text poste_b FK  text circuit  text liaison  int tension_kv }
    dispo { text ts PK  text ligne_id PK  text source PK  int valeur }
    transit { text ts PK  text ligne_id PK  real mw }
    evenement { int id PK  text ligne_id FK  text debut  text fin  int duree_h  int coherent }
    contrainte { text ligne_id PK  int numero PK  text texte }
    conso_semaine { text poste_id PK  int semaine PK  real mw }
    limite_reprise { text poste_id PK  text saison PK  real mw }
    consignation_manuelle { int id PK  text element_type  text element_id  text debut  text fin  text motif  text auteur }
```

| Table | Contenu | Origine | Réimport de l'Excel |
|---|---|---|---|
| `poste` | Postes 90 kV, coordonnées, poste source ou non | feuille `postes` + config | rechargée |
| `ligne` | Circuits (`Poste11-Poste21_A`), liaison, tension | feuille `lignes` | rechargée |
| `dispo` | Disponibilité horaire 0/1 du prévisionnel (`source` = `prev`, 2027) ; l'historique 2025 est dans `historique.db` | feuille `lignes_dispo_prev` | rechargée |
| `transit` | Vide dans la base principale : les transits 2025 sont dans `historique.db` | — | — |
| `evenement` | Travaux prévus, `coherent` = 1 si conforme à la série | `evenements_prev` | rechargée |
| `contrainte` | Contraintes textuelles par ligne | `contraintes_texte` | rechargée |
| `conso_semaine` | Consommation de pointe du soir par poste et semaine ISO | `contrainte_postes_antenne` | rechargée |
| `limite_reprise` | Capacité de reprise en secours (hiver / été) | `contrainte_postes_antenne` | rechargée |
| `consignation_manuelle` | Consignations saisies à la main | scripts / CSV | **conservée** |
| `import_log` | Journal des imports (date, fichier, empreinte SHA-256, avertissements) | import | complétée |
| `schema_version` | Migrations appliquées | `init_db.py` | conservée |

Dates : texte ISO 8601 sans fuseau (`2027-03-10T08:00:00`). Les bornes des événements et des
consignations manuelles sont **incluses**.

## Base historique (`data/historique.db`)

Tables `dispo` (source `histo`) et `transit`, plus les vues :

| Vue | Usage |
|---|---|
| `v_indisponibilites` | incidents 2025 reconstitués (début, fin, durée) |
| `v_statistiques_lignes` | par ligne : nombre d'incidents, heures hors service, taux d'indisponibilité |
| `v_transits_lignes` | transit moyen et maximal par ligne |
| `v_jours_multi_incidents` | jours avec plusieurs lignes hors service |

```sql
-- Lignes les moins disponibles en 2025
SELECT * FROM v_statistiques_lignes ORDER BY taux_indisponibilite_pct DESC LIMIT 10;
```

Pour croiser avec le réseau dans DB Browser : `ATTACH 'data/htb.db' AS reseau;` puis
`SELECT ... FROM v_statistiques_lignes s JOIN reseau.ligne l ON l.id = s.ligne_id`.

**2026, année fictive** (présentation) : copie heure pour heure de 2025 (disponibilités des lignes
et transits), dans les mêmes tables et la même série `histo`. L'historique couvre donc 2025 et
2026 (`timeline.sources.histo: [2025, 2026]`). La copie est refaite à chaque import de l'Excel,
d'après `timeline.annees_fictives` (`{2026: 2025}`), ou à la demande, sans réimporter :

```bash
uv run python scripts/generer_annees_fictives.py
```

## Base de simulation (`data/simulation.db`)

Tables `scenario`, `scenario_ouvrage`, `scenario_resultat`, `trajet`, `meteo_cache` et la vue `v_scenarios` (synthèse : ouvrages perdus, postes coupés, MW, déficit,
accès le plus long). Table `instantane` : snapshots complets de simulation pour comparaison multicritère et export. Détails dans [simulation.md](simulation.md).

Le **mode simulation de l'interface** y enregistre le réseau HTB modifié (postes ajoutés, déplacés,
renommés, lignes ajoutées, supprimées ou forcées en / hors service, groupes électrogènes) : tables
`sim_poste`, `sim_ligne` (`hors_service` NULL = suit la timeline), `sim_groupe` et
`sim_reseau_maj` (date du dernier enregistrement). Il est rechargé en revenant en simulation ;
« Réinitialiser » le remplace aussitôt par une copie du réseau réel. La base réelle n'est jamais
modifiée.
Routes : `GET` / `PUT` / `DELETE /simulation/reseau`.

## Base météo (`data/meteo.db`)

Table `meteo_horaire` : une ligne par heure et par nœud de la grille Open-Meteo (jamais la position
des postes), avec vent moyen, rafales, direction, pluie, CAPE et code temps. Elle couvre de m-3
(92 jours) à j+5 ; les heures passées sont des analyses, les heures à venir des prévisions.
Table `meteo_maj` : journal des téléchargements (période, nature `recent` ou `historique`,
nombre de lignes, statut). Tenue à jour par l'API (voir [meteo.md](meteo.md)).

```sql
-- Rafale maximale de chaque jour enregistré
SELECT substr(ts, 1, 10) AS jour, MAX(wind_gusts_10m) FROM meteo_horaire GROUP BY jour;
```

## Vues prêtes à l'emploi (base principale)

| Vue | Usage |
|---|---|
| `v_lignes` | Lignes avec coordonnées des extrémités et nombre de contraintes |
| `v_indisponibilites` | Périodes d'indisponibilité reconstituées depuis les séries, origine `evenement` (travaux) ou `serie` (fortuit) |
| `v_indisponibilites_toutes` | Les mêmes + les consignations manuelles |
| `v_chantiers_simultanes` | Jours où au moins 2 lignes sont hors service |
| `v_postes_secours_marge` | Par poste : conso max hiver / été, reprise, marge (négative = secours insuffisant) |

Exemples :

```sql
-- Travaux de 2027 les plus longs
SELECT ligne_id, debut, fin, nb_heures FROM v_indisponibilites
WHERE source = 'prev' ORDER BY nb_heures DESC LIMIT 10;

-- Postes dont le secours est insuffisant en hiver
SELECT poste, conso_max_hiver_mw, reprise_hiver_mw, marge_hiver_mw
FROM v_postes_secours_marge WHERE marge_hiver_mw < 0 ORDER BY marge_hiver_mw;

-- Journées de travaux simultanés en 2027
SELECT jour, nb_lignes, lignes FROM v_chantiers_simultanes WHERE source = 'prev';
```

Les vues utilisent les saisons par défaut (hiver = semaines 1–13 et 44–53). Les calculs de
l'application, eux, suivent `secours.seasons` de `config/config.yaml`.

## Modifier les données sans code

### Ajouter une consignation (chantier, scénario de démo)

```bash
uv run python scripts/consignations.py ajouter --ligne Poste21-Poste44 \
    --debut 2027-03-10T08:00 --fin 2027-03-12T17:00 --motif "Élagage" --auteur Laetitia
uv run python scripts/consignations.py ajouter --jeu-de-barres Poste25 --debut 2027-04-01T08:00 --fin 2027-04-01T18:00
uv run python scripts/consignations.py lister
uv run python scripts/consignations.py supprimer 3
```

Types : `--ligne`, `--disjoncteur-ligne`, `--jeu-de-barres`, `--disjoncteur-transfo`. L'API en tient
compte immédiatement (état `consigne`, origine `manuel`), y compris dans la frise des risques.

### Corriger une table via Excel (CSV)

```bash
uv run python scripts/export_csv.py                          # -> data/csv/*.csv (séparateur ;)
# ... modifier data/csv/limite_reprise.csv dans Excel ...
uv run python scripts/import_csv.py data/csv/limite_reprise.csv --verifier   # contrôle seul
uv run python scripts/import_csv.py data/csv/limite_reprise.csv              # écriture
```

Tables modifiables : `poste`, `contrainte`, `conso_semaine`, `limite_reprise`, `evenement`,
`consignation_manuelle`. Le contrôle refuse **tout le fichier** (rien n'est écrit) au moindre
problème : colonne manquante, valeur non numérique, valeur négative, poste ou ligne inconnu, saison
invalide, doublon, date de début postérieure à la fin. Les décimales à virgule sont acceptées.

Un réimport de l'Excel écrase ces tables. Pour garder vos corrections :
`uv run python scripts/import_data.py --appliquer-csv`. `data/csv/` n'est pas versionné (données réelles).

## Faire évoluer le schéma : migrations

Les fichiers `backend/data/migrations/<base>/NNN_description.sql` sont appliqués dans l'ordre, une
seule fois chacun (table `schema_version` de chaque base). Pour ajouter une colonne ou une table :

1. créer par exemple `backend/data/migrations/principale/004_ma_modification.sql` (ne jamais
   modifier une migration déjà appliquée) ;
2. lancer `uv run python scripts/init_db.py` : seule la nouvelle migration est appliquée, sans perte de données.

## Jeu de démonstration anonymisé

```bash
uv run python scripts/make_demo_dataset.py    # data/raw/... -> data/demo/reseau_demo.xlsx
uv run python scripts/import_data.py --demo
```

Même structure que l'Excel des coachs, avec : alias de `config.local.yaml` appliqués, tout nom qui
n'est pas de la forme `PosteNN` remplacé, coordonnées décalées aléatoirement (± 0,02°, graine fixe),
textes de contraintes génériques. Le script **refuse d'écrire** si un nom non anonymisé subsiste.
C'est le seul fichier Excel versionné : il permet au jury de lancer l'application sans les données
des coachs.
