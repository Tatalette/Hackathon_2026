# Simulation de catastrophes naturelles

Le chat du site (développé par l'équipe frontend) recueille la description d'une catastrophe
et appelle `POST /scenarios`. Le backend calcule les ouvrages perdus, les postes coupés, le secours
disponible et le temps d'accès des équipes, puis enregistre le scénario dans `data/simulation.db`.

```mermaid
flowchart LR
    U[Chat du frontend] -->|POST /scenarios| S[services/scenarios.py]
    S --> T[Tempête : orage paramétré<br/>+ exposition météo existante]
    S --> I[Incendie : lignes<br/>traversant la zone]
    S --> N[Inondation : postes<br/>dans la zone]
    T & I & N --> A[Analyse N-1 + secours<br/>réseau à cette date]
    A --> R[Circulation : accès<br/>des équipes]
    R --> DB[(simulation.db)]
```

## Les trois bases

| Fichier | Contenu | Accès de l'API |
|---|---|---|
| `data/htb.db` | réseau de référence, prévisionnel 2027, planning, consignations manuelles | lecture seule |
| `data/historique.db` | séries horaires 2025 (disponibilités) et transits | lecture seule |
| `data/simulation.db` | scénarios, ouvrages perdus, résultats, trajets, cache météo, réseau du mode simulation de l'interface | **lecture et écriture** |

L'API ouvre `htb.db` en lecture seule et y rattache `historique.db` (`ATTACH`) : deux vues
temporaires, `dispo_toutes` et `transit_tous`, réunissent les séries, si bien que le reste du code
ignore la séparation. Les données du réseau ne sont jamais écrites par l'application : les routes
de simulation n'écrivent que dans `simulation.db` (sécurité : une faille dans ces routes ne peut
pas altérer les données du réseau).

## Modèles de catastrophe (`backend/core/catastrophe.py`)

| Type | Ouvrages perdus | Paramètres |
|---|---|---|
| Tempête | Orage fictif (`core/meteo_scenario.py`) centré sur le lieu à mi-parcours, puis exposition des postes et lignes (`core/meteo.py`). Tombent les ouvrages dont l'exposition atteint `simulation.niveau_perte_tempete` (défaut : critique, rafales ≥ 100 km/h ou orage avec grêle). Une ligne exposée tombe ; un poste exposé perd son jeu de barres. | lieu, rafales max (km/h), rayon, cap, vitesse, durée |
| Tempête « réelle » | Même chaîne sur les **prévisions Open-Meteo** des 3 prochains jours (`mode_meteo: reel`) | — |
| Incendie | Lignes dont le tracé passe à moins du rayon du foyer | lieu, rayon |
| Inondation | Postes situés dans la zone : jeu de barres hors service | lieu, rayon |

Le réseau analysé est celui de la date choisie : en 2025 et 2027, les consignations connues
(séries, planning, consignations manuelles) sont prises en compte, ce qui permet de simuler
« une tempête pendant les travaux ». Hors de ces années, c'est le réseau complet.

## Circulation : accès des équipes (`services/circulation.py`)

Pour chaque poste coupé : départ du centre d'intervention le plus proche **situé hors de la zone
sinistrée** (`simulation.circulation.centres_intervention`, hypothèse à valider avec EDF).

- `mode: estimation` (défaut, hors ligne) : vol d'oiseau × 1,4 (sinuosité) à 50 km/h ;
- `mode: osrm` : itinéraire routier réel par OSRM (OpenStreetMap, gratuit, sans clé). Par
  confidentialité, la position du poste est arrondie à 0,05° (~5 km) avant l'envoi. Repli
  automatique sur l'estimation si le service ne répond pas.
- Poste dans la zone sinistrée : durée × `penalite_zone` (1,5).

Il ne s'agit pas d'un trafic en temps réel (les API de trafic en direct sont payantes) : c'est une
estimation du temps d'accès, indiquée comme telle.

## Contrat de l'API pour le frontend

### `POST /scenarios` (appelé par le chat du frontend)

```json
{"type": "incendie", "lieu": "Corte", "rayon_km": 8, "date_heure": "2027-03-10T18:00:00"}
```

| Champ | Obligatoire | Valeurs |
|---|---|---|
| `type` | oui | `tempete`, `incendie`, `inondation` |
| `lieu` | oui | une ville de `GET /scenarios/zones`, un poste (`Poste21`) ou `"42.7,9.45"` |
| `date_heure` | non | ISO 8601 ; défaut `simulation.date_defaut` (10/03/2027 18h, pendant des travaux) |
| `rayon_km` | non | défaut par type (tempête 12, incendie 6, inondation 4) |
| `intensite` | non | rafales max en km/h (tempête), défaut 130 |
| `cap_deg`, `vitesse_kmh`, `duree_h` | non | déplacement de la tempête (0° = vers le nord, 90° = vers l'est) |
| `mode_meteo` | non | `simule` (défaut) ou `reel` (prévisions Open-Meteo des 3 prochains jours) |
| `nom`, `auteur` | non | texte libre |

Erreurs : `422 LIEU_INCONNU` (avec la liste des zones dans `details`), `422 REQUETE_INVALIDE`.

**Pour le chat du frontend** : il suffit de demander à l'utilisateur le type et le lieu (les autres
champs ont des valeurs par défaut), d'appeler `POST /scenarios`, puis d'afficher `resume`
(postes coupés, MW, déficit, accès le plus long) et de dessiner `analyse.zone`,
`analyse.trajectoire` et `ouvrages_perdus` sur la carte. `GET /scenarios/zones` fournit la liste
des lieux à proposer en boutons.

### `GET /scenarios/{id}` (et réponse de `POST /scenarios`)

```json
{
  "scenario": {"id": 3, "nom": "Incendie – Corte – 10/03/2027 18h", "type": "incendie", "date_heure": "...",
               "centre_lat": 42.306, "centre_lon": 9.15, "rayon_km": 8, "intensite": null, ...},
  "ouvrages_perdus": [{"element_type": "ligne", "element_id": "Poste17-Poste20", "raison": "tracé à 2.1 km du feu", "valeur": 2.1}],
  "resume": {"nb_ouvrages_perdus": 6, "postes_coupes": ["Poste17", "..."], "nb_postes_coupes": 4, "mw_coupes": 17.25,
             "deficit_mw": 3.68, "postes_sans_secours": ["Poste17"], "nb_alertes_critiques_apres": 5,
             "acces_max_min": 126, "nb_consignations_prevues": 3},
  "analyse": {"zone": {"centre": {"lat": 42.306, "lon": 9.15}, "rayon_km": 8},
              "trajectoire": [{"instant": "...", "lat": 41.9, "lon": 8.9}],
              "secours": [...], "alertes": [...], "postes_non_alimentes": [...]},
  "trajets": [{"poste_id": "Poste20", "depart": "Bastia", "distance_km": 78.4, "duree_min": 126, "zone_sinistree": 1, "source": "estimation"}]
}
```

Pour la carte : cercle `analyse.zone`, trajectoire de la tempête `analyse.trajectoire` (ligne),
ouvrages perdus en rouge, postes coupés, et éventuellement les trajets (départ → poste).

### Autres routes

- `GET /scenarios` : liste des scénarios (vue `v_scenarios`) ;
- `GET /scenarios/zones` : lieux reconnus, valeurs par défaut, centres d'intervention.

## Évolutions possibles

- Trafic routier en temps réel (API payantes : TomTom, HERE) à la place de l'estimation.
- Zones d'incendie et d'inondation réelles (cartes des zones inondables, données SDIS).
