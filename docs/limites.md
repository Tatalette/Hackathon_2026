# Limites du prototype

## Modélisation électrique
- **Analyse topologique** (H13) : `/simulation` vérifie l'existence d'un chemin vers une source, pas
  la capacité des lignes restantes.
- **Surcharges par flux DC** (`/alertes/run`, `docs/alertes.md`) : les reports de charge sont calculés
  avec des réactances et capacités **fictives**, un profil horaire fictif et une production répartie
  à parts fixes entre les sources. Les MW annoncés illustrent la méthode, pas l'état réel. Le flux DC
  ignore tensions, pertes et puissance réactive : il ne détecte pas les problèmes de tension.
  Évolution possible : PowSyBl (open source, RTE) ou pandapower avec les caractéristiques réelles.
- **Postes sources** (H1) : la liste par défaut (Poste21, Poste27) est provisoire. Les résultats N-1
  dépendent directement de cette liste, modifiable dans `config/config.yaml`.
- Disjoncteurs et jeux de barres sont modélisés simplement (H12) : aucune donnée sur la structure
  interne des postes.
- Les postes de transit sans consommation ni reprise (H10) ont un secours « inconnu » : l'alerte est
  classée « majeur » sans chiffre en MW.

## Météo (`docs/meteo.md`)
- Exposition ≠ dégât : on signale les ouvrages dans la zone d'un orage ou de rafales fortes, sans
  probabilité de défaillance. Tracés de lignes supposés droits, grille d'environ 11 km.
- Prévisions réelles analysées sur le réseau complet moins les consignations simulées : les
  données réseau ne couvrent pas les dates des prévisions.

## Données
- Consommation hebdomadaire = pointe du soir (Q80), appliquée à toutes les heures de la semaine (H8).
- Pas de données en 2026 : une date hors 2025 et 2027 est refusée (H14).
- Transits disponibles uniquement pour l'historique 2025.
- Une extrémité de ligne n'a pas de coordonnées sans la configuration locale (H2) : elle n'apparaît
  pas sur la carte tant que l'alias n'est pas déclaré.

## Application
- Alertes mail : l'anti-doublon reconnaît une alerte par son type, sa ligne, sa cause et son début ;
  une alerte prolongée au-delà de la période déjà analysée peut être renvoyée.
- Pas de gestion d'utilisateurs : une clé d'API unique et optionnelle.
- Export PDF dépendant de LibreOffice ; repli : rapport HTML imprimable.
- Les rapports générés s'accumulent dans `output/reports/` (pas de purge automatique).
