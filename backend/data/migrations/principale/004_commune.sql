-- 004 : communes (référentiel public, API Découpage administratif de geo.api.gouv.fr).
-- Données ouvertes (Licence Ouverte Etalab 2.0) ; table JAMAIS vidée par l'import de l'Excel.
-- Rechargement : uv run python scripts/import_communes.py
CREATE TABLE IF NOT EXISTS commune (
    code_insee     TEXT PRIMARY KEY,            -- ex. 2A004
    nom            TEXT NOT NULL,
    nom_recherche  TEXT NOT NULL,               -- minuscules, sans accents ni tirets (recherche)
    departement    TEXT NOT NULL,               -- 2A ou 2B
    codes_postaux  TEXT NOT NULL DEFAULT '',    -- séparés par des virgules
    population     INTEGER,
    surface_ha     REAL,
    lat            REAL NOT NULL,               -- position affichée : la mairie (repli : centre)
    lon            REAL NOT NULL,
    centre_lat     REAL,                        -- centre géométrique du territoire communal
    centre_lon     REAL,
    source         TEXT NOT NULL,
    importe_le     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commune_nom_recherche ON commune(nom_recherche);
CREATE INDEX IF NOT EXISTS idx_commune_population ON commune(population);
