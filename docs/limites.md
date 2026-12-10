# Limites du prototype

## Modélisation électrique
- **Analyse topologique** (H13) : on vérifie l'existence d'un chemin vers une source, pas la capacité
  des lignes restantes. Les surcharges après report de charge ne sont pas calculées. Évolution
  possible : un calcul de répartition avec PowSyBl (outil open source de RTE) ou pandapower, à partir
  des caractéristiques électriques des lignes (absentes des données).
- **Postes sources** (H1) : la liste par défaut (Poste21, Poste27) est provisoire. Les résultats N-1
  dépendent directement de cette liste, modifiable dans `config/config.yaml`.
- Disjoncteurs et jeux de barres sont modélisés simplement (H12) : aucune donnée sur la structure
  interne des postes.
- Les postes de transit sans consommation ni reprise (H10) ont un secours « inconnu » : l'alerte est
  classée « majeur » sans chiffre en MW.

## Données
- Consommation hebdomadaire = pointe du soir (Q80), appliquée à toutes les heures de la semaine (H8).
- Pas de données en 2026 : une date hors 2025 et 2027 est refusée (H14).
- Transits disponibles uniquement pour l'historique 2025.
- Une extrémité de ligne n'a pas de coordonnées sans la configuration locale (H2) : elle n'apparaît
  pas sur la carte tant que l'alias n'est pas déclaré.

## Application
- Pas de gestion d'utilisateurs : une clé d'API unique et optionnelle.
- Export PDF dépendant de LibreOffice ; repli : rapport HTML imprimable.
- Les rapports générés s'accumulent dans `output/reports/` (pas de purge automatique).
