# Hypothèses de travail et points à valider avec les coachs EDF

Ce fichier liste ce que les données **ne disent pas** et le choix retenu par défaut.
Chaque choix est paramétrable dans `config/config.yaml` (sauf mention contraire), pour
pouvoir être corrigé sans toucher au code. Source des constats : `docs/exploration_donnees.md`.

Statuts : 🟡 à valider · ✅ validé (préciser par qui et quand) · ❌ invalidé.

| # | Sujet | Constat dans les données | Hypothèse retenue par défaut | Statut |
|---|-------|--------------------------|------------------------------|--------|
| H1 | **Postes sources / injections** | Aucune feuille n'identifie les postes de production ou d'injection. | Liste configurable `network.source_stations`. Par défaut : postes de plus fort degré (`Poste21`, `Poste27`), en attendant la vraie liste. Sans sources correctes, l'analyse N-1 n'a pas de sens physique. | 🟡 |
| H2 | **Nom de poste non anonymisé dans le fichier source** | Une extrémité de ligne porte un nom réel au lieu d'un identifiant `PosteXX`. Les coachs ont indiqué le poste anonymisé correspondant. | La correction est déclarée dans `config/config.local.yaml` (non versionné, modèle : `config/config.local.example.yaml`) et appliquée à la lecture de l'Excel. Après correction : 36 postes, 48 lignes, réseau connexe. Le nom réel et sa correspondance ne figurent jamais dans le dépôt. | ✅ coachs EDF, 10/12 |
| H3 | Cas de référence de la notice (consignation d'une ligne → risque sur la perte d'une seconde liaison) | Les identifiants anonymisés des quatre postes cités par la notice ne sont pas tous connus. | Test paramétré (`tests/test_cas_reference.py`) qui lit les identifiants dans la configuration locale, marqué `skip` tant qu'ils ne sont pas renseignés. | 🟡 |
| H4 | Valeurs de disponibilité | Valeurs observées : uniquement `0` et `1`. | `1` = disponible, `0` = indisponible. La distinction entre « consigné » et « indisponible » (fortuit) n'existe pas dans les séries : une indisponibilité est affichée comme « consigné » si un événement la couvre, sinon comme « indisponible ». Correspondance dans `states.mapping`. | 🟡 |
| H5 | Convention de durée des événements | Pour les 66 événements, `duration_h = fin − début + 1`, et toutes les heures `[début, fin]` valent 0 dans `lignes_dispo_prev`. | Bornes **incluses** : un événement couvre les pas horaires de `outage_begin` à `outage_end` compris. | 🟡 |
| H6 | Unité et signe des transits | Valeurs de 0 à 42,15, jamais négatives, à 0 exactement quand la ligne est indisponible. | Unité : MW. Valeur absolue, sans sens de transit. | 🟡 |
| H7 | Fuseau horaire | 8 760 pas horaires réguliers, sans trou ni doublon au changement d'heure. | Horodatage « naïf » sans changement d'heure (heure légale ignorée ou UTC). | 🟡 |
| H8 | Consommations des postes | Matrice de 52 semaines × 28 postes, valeurs de 0,82 à 44,3. Libellé « Pointe Soir Q80 ». | MW. Consommation de pointe du soir, quantile 80 %, par semaine ISO. Une seule valeur par semaine, sans distinction de jour ni d'heure. | 🟡 |
| H9 | Limites de reprise N-2 | Deux lignes (hiver / été), sans bornes de saison. `Poste29` n'a pas de limite. | Hiver = semaines 1–13 et 44–52, été = semaines 14–43 (configurable). Sans limite connue, le statut de secours est « inconnu » (pas « nul »). | 🟡 |
| H10 | Postes absents de la matrice de conso | `Poste16`, `Poste17`, `Poste35`, `Poste37`, `Poste41`, `Poste43`, `Poste44`, `Poste45` n'ont ni consommation ni limite. | Ce sont des postes de transit (sans clientèle). Leur perte est signalée sans chiffre en MW. | 🟡 |
| H11 | Sens de « reprise N-2 » | « Preprise poste N-2 limite » : puissance reprenable par le secours (réseau HTA, groupes) quand le poste est perdu. | Déficit = max(0, conso semaine − limite saison). Statut : total si déficit = 0, partiel si 0 < déficit < conso, nul si limite = 0. Seuils dans `secours.thresholds`. | 🟡 |
| H12 | Disjoncteur de transformateur, jeu de barres 90 kV | Absents des données. | Jeu de barres = mise hors service du nœud du poste (toutes ses lignes). Disjoncteur de transformateur = perte de la consommation du poste, sans effet sur la topologie HTB. Disjoncteur de ligne = ouverture de la ligne. | 🟡 |
| H13 | Capacité des lignes | Aucune capacité ni limite thermique fournie. | L'analyse N-1 est **topologique** (connexité aux sources), sans calcul de répartition des transits ni de surcharge. | 🟡 |
| H14 | Absence de prévision 2026 | Historique : 2025. Prévision : 2027. | Une date en dehors de ces deux années est refusée (erreur 422 explicite). Le jeu « historique » ou « prévision » est déduit de l'année. | 🟡 |
