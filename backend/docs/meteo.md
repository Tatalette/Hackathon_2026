# Météo : prévisions, déplacement des orages et exposition du réseau

## Objectif

Afficher la météo sur la carte (2D ou 3D), de m-3 à j+5, suivre le déplacement des orages et des
vents violents, et signaler à l'avance les postes et lignes HTB qui risquent d'être touchés (3
prochains jours), avec les conséquences de leur perte sur l'alimentation.

```mermaid
flowchart LR
    OM[Open-Meteo<br/>grille régulière] --> DB[(meteo.db<br/>m-3 → j+5)]
    DB --> G[Grille horaire]
    SC[Scénario fictif<br/>orage de démo] --> G
    G --> AFF[GET /meteo/grille<br/>affichage 2D/3D]
    G --> TR[Suivi des cellules<br/>GET /meteo/trajectoires]
    G --> EX[Exposition des postes<br/>et des lignes]
    EX --> CQ[Conséquences de la perte<br/>flux DC]
    CQ --> AL[POST /meteo/alertes]
```

| Fichier | Rôle |
|---------|------|
| `backend/data/meteo_open_meteo.py` | appel Open-Meteo par périodes de 14 jours au plus, sous la limite d'appels |
| `backend/data/meteo_repo.py` | base météo `data/meteo.db` : écriture, lecture d'une fenêtre, purge |
| `backend/core/meteo.py` | grille, interpolation, exposition, regroupement, suivi des cellules |
| `backend/core/meteo_scenario.py` | orage fictif qui traverse la Corse (démo, tests) |
| `backend/core/meteo_impact.py` | conséquences réseau de la perte des ouvrages exposés |
| `backend/app/services/meteo.py`, `app/api/meteo.py` | orchestration et endpoints |

## Source des données : Open-Meteo

Service gratuit et sans clé (https://open-meteo.com), qui agrège les modèles de Météo-France
(AROME, ARPEGE) et de l'ECMWF. Variables horaires utilisées : vent moyen et rafales à 10 m (km/h),
direction du vent (°), précipitations (mm), énergie orageuse CAPE (J/kg), code temps WMO.

**Confidentialité** : seule une grille régulière qui couvre la Corse (pas de 0,1°, soit environ
11 km, 266 points) est envoyée au service externe, jamais la position des postes. L'exposition de
chaque ouvrage est calculée localement par interpolation. La grille se règle dans `meteo.grille`.

### Stockage de m-3 à j+5 (`data/meteo.db`, non versionné)

Les heures téléchargées sont conservées dans la base météo (voir
[base_de_donnees.md](base_de_donnees.md)), de m-3 (`meteo.jours_passes`, 92 jours, le maximum
d'Open-Meteo) à j+5 (`meteo.forecast_days`, 6 jours aujourd'hui compris). Une tâche de fond,
lancée avec l'API :

1. toutes les heures (`meteo.rafraichissement_min`), réécrit d'hier à j+5 : hier s'achève en
   analyse, les prévisions évoluent ;
2. télécharge une fois pour toutes les jours passés manquants, par tranches de 14 jours (au-delà,
   Open-Meteo compte plusieurs appels par point) ; le premier remplissage prend quelques minutes ;
3. supprime les jours plus anciens que m-3.

Open-Meteo compte un appel par point et par tranche de 14 jours : 266 appels par heure, et environ
1 900 pour le premier remplissage, sous les 10 000 par jour de l'accès gratuit. Le client attend si
besoin pour rester sous `meteo.appels_par_minute` (500, pour 600 permis).

Si Open-Meteo ne répond pas, la base est servie telle quelle (nouvel essai 5 minutes plus tard) ;
si elle ne couvre pas l'heure en cours, l'API répond `503 METEO_INDISPONIBLE`.
`meteo.maj_automatique: false` désactive la tâche de fond (mise à jour à la demande seulement).

Les alertes, l'impact et la tempête « réelle » des scénarios analysent les
`meteo.horizon_analyse_jours` (3) jours à venir, depuis aujourd'hui 0 h.

## Détection des phénomènes

Maille par maille et heure par heure (seuils dans `meteo.seuils`) :

- **vent violent** : rafales ≥ 70 km/h (vigilance), ≥ 100 km/h (critique) ;
- **orage** : code WMO 95, 96 ou 99, ou CAPE ≥ 1 000 J/kg avec au moins 2 mm de pluie. Il est
  critique en cas de grêle (codes 96, 99) ou de rafales critiques. Un orage inclut ses rafales :
  on ne signale le vent violent seul qu'en l'absence d'orage.

## Exposition d'un poste ou d'une ligne

- **Poste** : valeurs interpolées (bilinéaire) à sa position. Un orage compte si l'une des 4
  mailles qui l'entourent est orageuse (approche prudente).
- **Ligne** : points échantillonnés tous les 2 km le long du tracé (droit entre ses deux postes),
  et c'est le **pire point** qui compte. Le point le plus exposé est renvoyé pour la carte.
- Les heures consécutives forment une exposition : son **début est l'heure d'arrivée** du
  phénomène (`dans_h` = délai depuis maintenant, 0 si déjà en cours).

## Déplacement des orages

Chaque heure, les mailles orageuses (ou à rafales critiques) contiguës forment une cellule, dont
on prend le centre pondéré par les rafales. Une cellule est rattachée à la trajectoire dont la
position, à l'heure précédente, est la plus proche (moins de 80 km). On en déduit la vitesse
(km/h) et le cap (0° = vers le nord, 90° = vers l'est). Les prévisions donnant déjà la position
heure par heure, l'heure d'arrivée sur un ouvrage vient directement de l'exposition.

## Conséquences sur le réseau

Les prévisions portent sur les jours qui viennent, en dehors des années couvertes par les données
réseau (2025 et 2027). Le réseau analysé est donc le **réseau complet moins les consignations
simulées** par l'utilisateur. La consommation est celle de la même semaine ISO × le profil horaire
(voir `docs/alertes.md`).

Pour chaque exposition (niveau ≥ `meteo.consequences_niveau_min`), on simule la perte de l'ouvrage
à l'heure d'arrivée du phénomène : une ligne tombe, ou, pour un poste, son jeu de barres (toutes
ses lignes). On compare les transits avant et après (flux DC) :

- **coupure** : d'autres postes perdent leur alimentation. La coupure du poste touché lui-même va
  de soi ; elle est donnée à part (`conso_poste_touche_mw`) ;
- **surcharge** : des lignes dépassent leur capacité après le report de charge ;
- **aucune** : le réseau absorbe la perte.

**Pertes simultanées** : quand plusieurs ouvrages sont en exposition critique à la même heure
(un orage qui traverse un couloir de lignes), on simule leur perte conjointe. Elle n'est remontée
que si elle provoque des effets **en plus** de ceux des pertes prises une à une.

Une consignation aggrave l'exposition : avec une ligne en travaux, l'ouvrage restant devient seul
à alimenter une zone, et sa perte sous l'orage la coupe.

## Scénario de démonstration

`source=scenario` remplace les prévisions par un orage FICTIF (`meteo.scenario`) : une cellule de
9 km de rayon, avec des rafales jusqu'à 120 km/h et de la grêle au centre. Elle part au sud-ouest de l'île
6 h après l'heure courante et la traverse vers le nord-est à 25 km/h. Toute la chaîne est
identique à celle des prévisions réelles. La démo affiche donc toujours des alertes, et les tests
sont reproductibles.

## Risque de déclenchement à une heure donnée (`/meteo/impact`)

Pour l'heure X choisie (curseur temporel), chaque ouvrage est croisé avec la grille météo :

- **ouvrages** : lignes et postes HTB (base principale), tronçons HTA **aériens** (base `bt.db`, avec
  la position de leurs deux extrémités). Les câbles souterrains ne sont pas sensibles au vent ni à la foudre ;
- **exposition** : une ligne est échantillonnée tous les `pas_echantillonnage_ligne_km` ; en chaque point
  on interpole les rafales et on regarde si la maille est sous un orage (avec ou sans grêle) ;
- **probabilité de déclenchement** (`core/meteo_risque.py`, réglages `meteo.fragilite`) :
  - vent : courbe logistique par km et par heure, `p = p_max / (1 + exp(-(rafale - r50) / largeur))`.
    Une ligne HTA sur poteaux (`r50` = 105 km/h, chutes d'arbres) est plus fragile qu'une ligne HTB
    (`r50` = 140 km/h) ;
  - orage : probabilité constante par km et par heure passés sous la cellule (foudre), doublée avec la grêle ;
  - les taux s'additionnent le long de la ligne : `P = 1 − exp(−Σ λ·longueur)`. Une longue ligne
    traversant la tempête risque donc plus qu'un court tronçon. Un poste compte pour 1 km équivalent ;
  - `probabilite_episode` cumule toutes les heures de la prévision : `1 − Π(1 − P(heure))` ;
- **conséquences de la perte** :
  - HTB : flux DC (postes HTB coupés, surcharges), puis clients HTA desservis sous ces postes ;
  - HTA : coupure de l'aval du tronçon, puis reprise par bouclage avec contrôle des tensions
    (`clients_coupes` = `clients_realimentes` + `clients_sans_courant`) ;
- **risque** = probabilité dans l'heure × clients sans courant. Les ouvrages sont triés par risque, et
  les totaux donnent le nombre de déclenchements attendus et de clients sans courant attendus.

Les paramètres des courbes sont pédagogiques : ils se calibrent sur l'historique des incidents
(rafale et orage relevés au moment de chaque déclenchement).

```bash
curl "localhost:8000/meteo/impact?source=scenario&dans_h=3"
curl "localhost:8000/meteo/impact/chronologie?source=scenario&reseau=hta"
```

## API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/meteo/grille?source=prevision&variables=wind_gusts_10m,weather_code&pas_h=1` | Grille horaire : `valeurs[variable][instant][lat][lon]`, `lats`, `lons`, `instants`, `unites`. Prévision : d'aujourd'hui 0 h à j+5, ou `&debut=…&fin=…` (heures ISO, 8 jours au plus) n'importe où de m-3 à j+5 |
| GET | `/meteo/plage` | Période enregistrée (`debut`, `fin`), `maintenant`, `modele`, `mis_a_jour_le` |
| GET | `/meteo/trajectoires?source=prevision` | GeoJSON : une LineString par cellule (`phenomene`, `debut`, `fin`, `vitesse_kmh`, `cap_deg`, `rafale_max_kmh`, `points` horaires) |
| POST | `/meteo/alertes` | `{source, consignations: [Element], niveau_min?}` → expositions et conséquences |
| GET | `/meteo/impact?source=&datetime=` (ou `dans_h=`) `&reseau=tous\|htb\|hta` | Ouvrages menacés à cette heure, probabilité de déclenchement, clients sans courant, cellules présentes |
| GET | `/meteo/impact/chronologie?source=&reseau=` | Heure par heure : ouvrages exposés, déclenchements et clients sans courant attendus |
| GET | `/config/ui` | entrée `meteo` : libellés, couleurs et seuils des phénomènes |

Exemple d'alerte :

```json
{
  "element_type": "ligne", "element_id": "Poste21-Poste36", "phenomene": "vent_violent",
  "niveau": "critique", "debut": "2026-12-11T04:00:00", "fin": "2026-12-11T08:00:00", "dans_h": 14.0,
  "rafale_max_kmh": 105.2, "point_max": [42.68, 9.43], "conso_poste_touche_mw": 0.0,
  "consequences": {"gravite": "coupure", "lignes_perdues": ["Poste21-Poste36"],
                   "postes_coupes": ["Poste36"], "charge_coupee_mw": 5.2, "surcharges": []},
  "message": "Vent violent (critique) sur la ligne Poste21-Poste36 dans 14 h (...). Sa perte couperait Poste36 (5 MW)."
}
```

**Pour le front** : la grille alimente une carte de chaleur (2D), des colonnes ou une surface
extrudée (3D, deck.gl `GridLayer` / `ColumnLayer`) et des flèches de vent (`wind_direction_10m`).
Les trajectoires s'affichent en lignes fléchées, avec un curseur temporel commun.

## Limites

- **Exposition ≠ dégât** : une ligne exposée à un orage n'est pas forcément perdue. On signale un
  risque, pas une probabilité de défaillance (pas de modèle de fragilité des ouvrages).
- Tracé des lignes supposé droit entre les deux postes : les vrais tracés ne sont pas fournis.
- Résolution : environ 11 km de grille, et 1,3 à 2,5 km selon les modèles. Les phénomènes très
  localisés (rafale isolée, foudre) peuvent échapper au calcul.
- Prévisions réelles sur le réseau complet : les consignations prévues (données 2027) ne sont pas
  prises en compte, seules les consignations simulées le sont.
- Conséquences calculées avec les paramètres de lignes fictifs du flux DC (voir `docs/alertes.md`).
