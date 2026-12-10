-- 002 : consignations saisies à la main (chantier ajouté, scénario de test...).
-- Cette table n'est JAMAIS vidée par l'import de l'Excel.
CREATE TABLE IF NOT EXISTS consignation_manuelle (
    id           INTEGER PRIMARY KEY,
    element_type TEXT NOT NULL CHECK (element_type IN ('ligne', 'disjoncteur_ligne', 'jeu_de_barres', 'disjoncteur_transfo')),
    element_id   TEXT NOT NULL,             -- ligne ou poste selon element_type (contrôlé par les scripts)
    debut        TEXT NOT NULL,             -- ISO 8601, borne incluse
    fin          TEXT NOT NULL,             -- ISO 8601, borne incluse
    motif        TEXT NOT NULL DEFAULT '',
    auteur       TEXT NOT NULL DEFAULT '',
    cree_le      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
    CHECK (debut <= fin)
);
CREATE INDEX IF NOT EXISTS idx_consignation_manuelle_periode ON consignation_manuelle(debut, fin);
