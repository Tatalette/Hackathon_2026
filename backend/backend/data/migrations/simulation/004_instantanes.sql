-- simulation.db / 002 : instantanés (snapshots) du réseau pour comparaison.
CREATE TABLE IF NOT EXISTS instantane (
    id           INTEGER PRIMARY KEY,
    label        TEXT NOT NULL DEFAULT '',
    date_heure   TEXT NOT NULL,              -- ISO 8601, heure de la situation capturée
    consignations_json TEXT NOT NULL DEFAULT '[]', -- éléments consignés [{"type":"..","id":".."},...]
    etat_json    TEXT NOT NULL,              -- résultat complet de simulation() sérialisé
    auteur       TEXT NOT NULL DEFAULT '',
    cree_le      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);
