-- simulation.db / 004 : consignations de lignes HTB saisies dans l'interface (dates de début et de
-- fin incluses). Elles comptent comme les consignations manuelles de la base principale : la ligne
-- est « consignée » (origine manuel) sur toute la période. La base principale reste en lecture seule.
CREATE TABLE IF NOT EXISTS consignation_saisie (
    id       INTEGER PRIMARY KEY,
    ligne_id TEXT NOT NULL,
    debut    TEXT NOT NULL,             -- ISO 8601 à l'heure, borne incluse
    fin      TEXT NOT NULL,             -- ISO 8601 à l'heure, borne incluse
    motif    TEXT NOT NULL DEFAULT '',
    cree_le  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
    CHECK (debut <= fin)
);
CREATE INDEX IF NOT EXISTS idx_consignation_saisie_periode ON consignation_saisie(debut, fin);
