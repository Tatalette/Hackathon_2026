# Algorithme d'alerte : surcharges et coupures, envoi par mail

Complète l'analyse N-1 topologique (`core/n1.py`, qui dit *qui* perd son alimentation) par le
calcul des **transits** : quand une ligne s'ouvre, sa puissance se reporte sur les autres, qui
peuvent dépasser leur capacité.

| Fichier | Rôle |
|---------|------|
| `backend/core/flux_dc.py` | calcul des transits (flux DC), îlot par îlot |
| `backend/core/surcharges.py` | surcharges en N et N-1, filtre des fragilités permanentes, agrégation |
| `backend/app/services/surcharges.py` | période → état du réseau (`ServiceReseau`) → analyses → mail |
| `backend/notifications/mailer.py` | mail texte + HTML, SMTP, repli en fichier `.eml` |
| `backend/data/parametres_lignes.py` | lecture des réactances et capacités |
| `scripts/run_alertes.py`, `POST /alertes/run` | commande et endpoint |
| `scripts/generate_line_params.py` | génération des paramètres fictifs |

## Ce que fait l'algorithme

Pour une période donnée (ex. les 48 prochaines heures) et un scénario facultatif de
consignations, l'algorithme répond à trois questions, heure par heure :

1. **Quelles lignes sont disponibles ?** État fourni par `ServiceReseau.etat` : séries historique
   (2025) ou prévisionnelle (2027), événements, consignations manuelles et consignations du
   scénario. Un jeu de barres consigné ouvre toutes les lignes du poste ; un disjoncteur de
   transformateur consigné annule la consommation du poste (H12).
2. **Comment la puissance se répartit-elle ?** Calcul des transits par flux DC sur le réseau
   privé des lignes indisponibles.
3. **Que se passe-t-il si on perd en plus une ligne ?** (N-1) Recalcul des transits sans chaque
   ligne encore en service, tour à tour.

Il en tire trois types d'alertes, au niveau **vigilance** (charge ≥ 90 %) ou **critique**
(≥ 100 %). Les seuils se règlent dans `config.yaml`, section `surcharges`.

| Type | Signification |
|------|---------------|
| `surcharge` | En l'état, sans perte supplémentaire, une ligne dépasse un seuil. |
| `risque_n1_surcharge` | Si une ligne précise est perdue, sa puissance se reporte et une autre ligne dépasse un seuil. |
| `risque_n1_coupure` | Si une ligne précise est perdue, des postes ne sont plus reliés à aucun poste source. |

Les heures consécutives d'un même constat sont regroupées en une seule alerte, avec sa période
et ses valeurs maximales. Les alertes nouvelles sont envoyées par mail ; une alerte déjà envoyée
ne l'est plus, sauf avec `--forcer`.

```mermaid
flowchart LR
    D[Disponibilités<br/>histo / prév.] --> I
    C[Consignations<br/>du scénario] --> I[Lignes indisponibles<br/>à l'instant t]
    L[Conso. hebdo ×<br/>profil horaire] --> F
    I --> F[Flux DC état N]
    F --> N1[Flux DC sans chaque<br/>ligne en service]
    R[Même calcul sur<br/>le réseau complet] --> FI
    N1 --> FI[Filtre : risques créés<br/>par les indisponibilités]
    FI --> A[Agrégation sur<br/>la période]
    A --> M[Mail SMTP<br/>nouvelles alertes]
    A --> API[POST /alertes/run]
```

## Le flux DC, en bref

Méthode standard des études N-1 rapides des gestionnaires de réseau. Chaque ligne est
représentée par sa réactance x ; chaque poste reçoit un angle θ. Le transit d'une ligne vaut
(θa − θb) / x, et on résout le système linéaire B·θ = P, où P est le bilan production − consommation
de chaque poste. La puissance passe donc davantage par les chemins de faible réactance (courts,
doublés). Quand une ligne s'ouvre, sa puissance se reporte sur les autres selon ces mêmes lois.

Le réseau est traité **îlot par îlot**. Un îlot contenant un poste source est équilibré : ses
sources produisent sa consommation, au prorata des parts configurées. Un îlot sans source n'est
pas alimenté : c'est une coupure.

## Fragilités permanentes et risques créés

Un poste raccordé par une seule ligne (en antenne) est coupé si cette ligne tombe, travaux ou non.
Ce n'est pas une information utile pour décider d'une consignation. À chaque instant, le même
calcul est donc refait sur le **réseau complet**, et seuls les constats absents de cette référence
sont remontés : ce sont les risques **créés par les indisponibilités**.
(`alerts.only_new_risks: false` pour tout afficher.)

## Données fictives générées

Les données EDF ne contiennent ni réactance ni capacité de ligne, ni répartition de la production.
Le script `scripts/generate_line_params.py` (base importée requise) fabrique des valeurs plausibles
et reproductibles dans `config/lignes_parametres_fictifs.csv` :

- **réactance** : distance entre les postes × 1,2 (détour) × 0,4 Ω/km, convertie en p.u. ;
- **capacité** : le réseau réel est dimensionné pour supporter n'importe quelle perte simple
  (règle du N-1). La capacité vaut donc le transit maximal de l'année, réseau complet ou après
  une perte simple, × une marge aléatoire de 5 à 30 %, au multiple de 5 MW supérieur (min. 30 MW).
  Le réseau complet est ainsi sûr ; les alertes ne viennent que des cumuls indisponibilité + perte.

La consommation horaire d'un poste vaut sa pointe hebdomadaire (matrice des coachs) × un profil
horaire fictif (`flux.hourly_profile`). Les postes sources sont ceux de `network.source_stations`
(hypothèse H1), à parts égales sauf indication dans `flux.source_shares`.

Pour utiliser des valeurs réelles : remplacer le CSV (mêmes colonnes) et la liste des sources.

## Utilisation

```bash
# Faux serveur mail de démo (interface : http://localhost:8025)
docker compose up -d mailpit

# Commande : analyse de 24 h avec une consignation simulée, envoi des nouvelles alertes
uv run python scripts/run_alertes.py --debut 2027-06-15T08:00 --horizon 24 \
    --consigne ligne:Poste24-Poste34 --mail
#   autres types : --consigne jeu_de_barres:Poste25, --consigne disjoncteur_transfo:Poste31

# API
uv run uvicorn backend.app.main:app --reload --port 8000
curl -X POST localhost:8000/alertes/run -H 'content-type: application/json' -d '{
  "datetime": "2027-06-15T08:00", "horizon_h": 24, "envoyer_mail": true,
  "consignations": [{"type": "ligne", "id": "Poste24-Poste34"}]}'
```

Réponse : `{debut, fin, nb_instants, consignations, nb_critiques, alertes: [{cle, type, niveau,
message, ligne_concernee, ligne_perdue, debut, fin, taux_charge_max, transit_max_mw, capacite_mw,
postes_coupes, charge_coupee_max_mw, lignes_indisponibles, nouvelle}], mail: {mode, detail} | null}`.

Sans serveur SMTP joignable, le mail est écrit dans `output/mails/*.eml` (ouvrable dans un client
mail) au lieu d'échouer. Pour un vrai serveur : `mail.smtp_host`, `mail.smtp_port`,
`mail.use_starttls` dans `config.local.yaml`, identifiants dans `SMTP_USER` / `SMTP_PASSWORD`.

Code retour de la commande : 0 sans alerte critique, 1 avec au moins une alerte critique,
2 en cas d'erreur de saisie. Cela permet de l'enchaîner dans cron ou dans un script.

## Limites

- **Paramètres fictifs** : réactances, capacités, postes sources et profil horaire sont inventés.
  Les MW annoncés illustrent la méthode, pas l'état réel du réseau.
- **Flux DC** : pas de tensions, pas de pertes, pas de puissance réactive. Le calcul détecte
  les surcharges de transit, pas les problèmes de tension (surtension, chute de tension).
- **Production figée** : les sources se partagent la consommation selon des parts fixes. Pas de
  redispatching, pas de limite de production, pas de reprise par le réseau HTA (voir l'analyse de
  secours, à venir).
- **Consommation** : pointe hebdomadaire × profil horaire, sans variation selon le jour.
- **Anti-doublon** : une alerte est reconnue par son type, sa ligne, sa cause et son début. Une
  alerte qui se prolonge au-delà de la période déjà analysée peut être renvoyée avec un nouveau début.
