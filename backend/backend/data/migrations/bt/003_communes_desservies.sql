-- 003 : chaque nœud HTA est une commune ; chaque départ se termine sur une commune.
ALTER TABLE ligne_hta ADD COLUMN commune_insee TEXT;          -- commune à l'extrémité du tronçon
ALTER TABLE ligne_hta ADD COLUMN commune_nom TEXT;
ALTER TABLE poste_distribution ADD COLUMN commune_insee TEXT;
CREATE INDEX IF NOT EXISTS idx_ligne_hta_commune ON ligne_hta(commune_insee);
CREATE INDEX IF NOT EXISTS idx_poste_distribution_commune ON poste_distribution(commune_insee);
