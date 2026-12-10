# Rapport d'exploration des données

Généré par `scripts/explore_data.py` — ne pas éditer à la main.

## Synthèse des anomalies

- contrainte_postes_antenne : limites de reprise manquantes pour ['Poste29']

## Feuilles présentes

`postes`, `lignes`, `lignes_dispo_histo`, `lignes_dispo_prev`, `evenements_prev`, `lignes_puissance_histo`, `contraintes_texte`, `contrainte_postes_antenne`

Corrections de noms appliquées depuis la configuration locale : 1 ligne(s).

## Feuille `postes`

36 lignes, colonnes : ['name', 'Latitude', 'Longitude']
| colonne   | type    |   manquants |   distincts |
|:----------|:--------|------------:|------------:|
| name      | str     |           0 |          36 |
| Latitude  | float64 |           0 |          35 |
| Longitude | float64 |           0 |          35 |

- Latitude : min 41.3711, max 42.8063
- Longitude : min 8.7038, max 9.4936

## Feuille `lignes`

48 lignes, colonnes : ['name']
- Liaisons à circuits multiples (5) :
  - Poste11-Poste21 : ['Poste11-Poste21_A', 'Poste11-Poste21_B']
  - Poste13-Poste31 : ['Poste13-Poste31_A', 'Poste13-Poste31_B']
  - Poste16-Poste25 : ['Poste16-Poste25_A', 'Poste16-Poste25_B']
  - Poste21-Poste25 : ['Poste21-Poste25_A', 'Poste21-Poste25_B']
  - Poste27-Poste41 : ['Poste27-Poste41_A', 'Poste27-Poste41_B']
- Graphe : 36 nœuds, 48 arêtes, 1 composante(s) connexe(s)
- Degré des postes (nb de circuits) : {1: 4, 2: 18, 3: 7, 4: 4, 5: 1, 7: 2} (degré → nombre de postes)
- Postes de degré 1 (antennes) : ['Poste15', 'Poste28', 'Poste36', 'Poste39']
- Postes de degré max : [('Poste21', 7), ('Poste27', 7), ('Poste25', 5), ('Poste16', 4), ('Poste20', 4)]

## Feuille `lignes_dispo_histo`

8760 lignes × 49 colonnes (1 timestamp + 48 lignes)
- Période : 2025-01-01 00:00:00 → 2025-12-31 23:00:00
- Pas de temps observés : {Timedelta('0 days 01:00:00'): np.int64(8759)}
- Types des valeurs : {'int64': 48}
- Valeurs distinctes (occurrences) : {1: np.int64(399456), 0: np.int64(21024)}

## Feuille `lignes_dispo_prev`

8760 lignes × 49 colonnes (1 timestamp + 48 lignes)
- Période : 2027-01-01 00:00:00 → 2027-12-31 23:00:00
- Pas de temps observés : {Timedelta('0 days 01:00:00'): np.int64(8759)}
- Types des valeurs : {'int64': 48}
- Valeurs distinctes (occurrences) : {1: np.int64(409956), 0: np.int64(10524)}

## Feuille `lignes_puissance_histo`

8760 lignes × 49 colonnes (1 timestamp + 48 lignes)
- Période : 2025-01-01 00:00:00 → 2025-12-31 23:00:00
- Pas de temps observés : {Timedelta('0 days 01:00:00'): np.int64(8759)}
- Types des valeurs : {'float64': 48}
- Valeurs numériques : min 0.000, max 42.150, moyenne 19.016, nb de zéros 21024, nb de négatifs 0

### Indisponibilités dans `lignes_dispo_histo`

- Lignes ayant au moins une indisponibilité : 45 / 48
| ligne             |   episodes |   heures_off |   duree_max_h |
|:------------------|-----------:|-------------:|--------------:|
| Poste23-Poste44   |          8 |          961 |           237 |
| Poste12-Poste21   |          4 |          949 |           287 |
| Poste27-Poste45   |          7 |          942 |           206 |
| Poste39-Poste45   |          6 |          835 |           253 |
| Poste16-Poste26   |          5 |          784 |           257 |
| Poste20-Poste26   |          4 |          784 |           341 |
| Poste19-Poste37   |          6 |          744 |           259 |
| Poste11-Poste21_B |          5 |          686 |           240 |
| Poste16-Poste40   |          6 |          665 |           180 |
| Poste27-Poste41_A |          6 |          645 |           145 |
| Poste24-Poste43   |          4 |          634 |           231 |
| Poste18-Poste29   |          3 |          608 |           267 |
| Poste13-Poste31_B |          3 |          600 |           314 |
| Poste10-Poste43   |          4 |          597 |           269 |
| Poste12-Poste25   |          4 |          593 |           260 |

- Nombre max de lignes indisponibles simultanément : 3 (le 2025-01-09 03:00:00)

### Indisponibilités dans `lignes_dispo_prev`

- Lignes ayant au moins une indisponibilité : 38 / 48
| ligne             |   episodes |   heures_off |   duree_max_h |
|:------------------|-----------:|-------------:|--------------:|
| Poste16-Poste25_A |          4 |          760 |           274 |
| Poste34-Poste37   |          4 |          592 |           274 |
| Poste17-Poste19   |          2 |          548 |           274 |
| Poste17-Poste20   |          3 |          486 |           274 |
| Poste20-Poste27   |          3 |          486 |           274 |
| Poste20-Poste35   |          3 |          486 |           274 |
| Poste44-Poste28   |          3 |          486 |           274 |
| Poste22-Poste42   |          2 |          380 |           274 |
| Poste27-Poste41_A |          2 |          380 |           274 |
| Poste21-Poste25_A |          2 |          380 |           274 |
| Poste15-Poste23   |          2 |          380 |           274 |
| Poste11-Poste21_B |          2 |          380 |           274 |
| Poste18-Poste29   |          3 |          318 |           106 |
| Poste20-Poste26   |          1 |          274 |           274 |
| Poste27-Poste41_B |          1 |          274 |           274 |

- Nombre max de lignes indisponibles simultanément : 3 (le 2027-03-01 08:00:00)

## Feuille `evenements_prev`

66 événements, colonnes : ['name', 'outage_begin', 'outage_end', 'duration_h']
| colonne      | type           |   manquants |   distincts |
|:-------------|:---------------|------------:|------------:|
| name         | str            |           0 |          38 |
| outage_begin | datetime64[us] |           0 |          28 |
| outage_end   | datetime64[us] |           0 |          28 |
| duration_h   | int64          |           0 |           2 |

- Période : 2027-03-01 08:00:00 → 2027-11-26 17:00:00
- Convention de durée (nb d'événements compatibles sur 66) : {'duration_h == fin - début': np.int64(0), 'duration_h == fin - début + 1 (inclusif)': np.int64(66)}
- Événements dont au moins une heure n'est pas à 0 dans `lignes_dispo_prev` : 0
- Heures à 0 dans `lignes_dispo_prev` non couvertes par un événement : 0

## Cohérence `lignes_puissance_histo` ↔ `lignes_dispo_histo`

- Heures « indisponible » avec transit non nul : 0
- Heures « disponible » avec transit nul : 0
- Unité des transits non précisée (MW supposés, signe = sens du transit ?) : à valider.

## Feuille `contraintes_texte`

125 contraintes, colonnes : ['line', 'constraint number', 'texte']
| colonne           | type   |   manquants |   distincts |
|:------------------|:-------|------------:|------------:|
| line              | str    |           0 |          48 |
| constraint number | int64  |           0 |           4 |
| texte             | str    |           0 |         125 |

- Lignes couvertes : 48 / 48 ; sans contrainte : []
- Nb de contraintes par ligne : {3: 11, 4: 15, 2: 10, 1: 12}
- Exemple : « line Poste10-Poste24, constraint 1, random text blah blah blah »

## Feuille `contrainte_postes_antenne` (matrice brute)

Dimensions brutes : (56, 29). Aperçu des 5 premières lignes, 6 premières colonnes :
```
                                 0          1          2          3          4         5
0                  Pointe Soir Q80        NaN        NaN        NaN        NaN       NaN
1  Preprise poste N-2 limite hiver         44         28         24         13        36
2    Preprise poste N-2 limite été         44         24         21         13        36
3                              NaN    Poste10    Poste11    Poste12    Poste13   Poste14
4                                1  38.872227  36.749657  17.287894  11.611168  44.33668
```
- Libellés des 3 premières lignes (colonne A) : ['Pointe Soir Q80', 'Preprise poste N-2 limite hiver', 'Preprise poste N-2 limite été']
- Postes listés ligne 4 : 28 — ['Poste10', 'Poste11', 'Poste12', 'Poste13', 'Poste14', 'Poste15', 'Poste18', 'Poste19', 'Poste20', 'Poste21', 'Poste22', 'Poste23', 'Poste24', 'Poste25', 'Poste26', 'Poste27', 'Poste28', 'Poste29', 'Poste30', 'Poste31', 'Poste32', 'Poste33', 'Poste34', 'Poste36', 'Poste38', 'Poste39', 'Poste40', 'Poste42']
- Postes du référentiel absents de la matrice : ['Poste16', 'Poste17', 'Poste35', 'Poste37', 'Poste41', 'Poste43', 'Poste44', 'Poste45']
- Index des lignes de données (col A) : 1 → 52, 52 valeurs, non numériques : 0
- Consommations : min 0.82, max 44.34 (unité supposée MW), manquants 0
- Limites de reprise N-2 (hiver / été) :
| poste   |   hiver |   ete |
|:--------|--------:|------:|
| Poste10 |    44   |  44   |
| Poste11 |    28   |  24   |
| Poste12 |    24   |  21   |
| Poste13 |    13   |  13   |
| Poste14 |    36   |  36   |
| Poste15 |    16   |  16   |
| Poste18 |    18   |  16   |
| Poste19 |     9   |   8   |
| Poste20 |    12   |  12   |
| Poste21 |    25   |  25   |
| Poste22 |    16   |  16   |
| Poste23 |    17   |  17   |
| Poste24 |    31   |  31   |
| Poste25 |    30   |  30   |
| Poste26 |     5.5 |   5.5 |
| Poste27 |     8   |   8   |
| Poste28 |     7.5 |   7.5 |
| Poste29 |   nan   | nan   |
| Poste30 |    10   |  10   |
| Poste31 |    27   |  25   |
| Poste32 |    20   |  20   |
| Poste33 |     7   |   7   |
| Poste34 |    13   |  13   |
| Poste36 |     8   |   8   |
| Poste38 |    15   |  15   |
| Poste39 |     7   |   7   |
| Poste40 |    20   |  20   |
| Poste42 |     9   |   9   |

- Postes dont la conso max dépasse la limite de reprise (sur l'année) : 36
  - Poste11 (hiver) : conso max 39.5 > limite 28.0
  - Poste11 (ete) : conso max 39.5 > limite 24.0
  - Poste13 (hiver) : conso max 19.2 > limite 13.0
  - Poste13 (ete) : conso max 19.2 > limite 13.0
  - Poste14 (hiver) : conso max 44.3 > limite 36.0
  - Poste14 (ete) : conso max 44.3 > limite 36.0
  - Poste15 (hiver) : conso max 20.3 > limite 16.0
  - Poste15 (ete) : conso max 20.3 > limite 16.0
  - Poste20 (hiver) : conso max 19.2 > limite 12.0
  - Poste20 (ete) : conso max 19.2 > limite 12.0
  - Poste21 (hiver) : conso max 30.1 > limite 25.0
  - Poste21 (ete) : conso max 30.1 > limite 25.0
  - Poste23 (hiver) : conso max 27.7 > limite 17.0
  - Poste23 (ete) : conso max 27.7 > limite 17.0
  - Poste24 (hiver) : conso max 41.1 > limite 31.0
  - Poste24 (ete) : conso max 41.1 > limite 31.0
  - Poste25 (hiver) : conso max 32.0 > limite 30.0
  - Poste25 (ete) : conso max 32.0 > limite 30.0
  - Poste26 (hiver) : conso max 7.5 > limite 5.5
  - Poste26 (ete) : conso max 7.5 > limite 5.5
  - Poste28 (hiver) : conso max 9.6 > limite 7.5
  - Poste28 (ete) : conso max 9.6 > limite 7.5
  - Poste30 (hiver) : conso max 12.5 > limite 10.0
  - Poste30 (ete) : conso max 12.5 > limite 10.0
  - Poste31 (hiver) : conso max 43.6 > limite 27.0
  - Poste31 (ete) : conso max 43.6 > limite 25.0
  - Poste32 (hiver) : conso max 21.0 > limite 20.0
  - Poste32 (ete) : conso max 21.0 > limite 20.0
  - Poste34 (hiver) : conso max 15.1 > limite 13.0
  - Poste34 (ete) : conso max 15.1 > limite 13.0
  - Poste36 (hiver) : conso max 9.9 > limite 8.0
  - Poste36 (ete) : conso max 9.9 > limite 8.0
  - Poste38 (hiver) : conso max 15.9 > limite 15.0
  - Poste38 (ete) : conso max 15.9 > limite 15.0
  - Poste39 (hiver) : conso max 7.3 > limite 7.0
  - Poste39 (ete) : conso max 7.3 > limite 7.0
- ⚠️ contrainte_postes_antenne : limites de reprise manquantes pour ['Poste29']
- Saisons hiver / été : bornes (semaines) non fournies → à valider avec EDF.
