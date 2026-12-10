-- meteo.db / 001 : météo horaire Open-Meteo sur la grille régulière (jamais les positions des
-- postes), conservée de m-3 (92 jours) à j+5. Les heures passées sont des analyses, les heures à
-- venir des prévisions, réécrites à chaque mise à jour.
CREATE TABLE IF NOT EXISTS meteo_horaire (
    ts                 TEXT NOT NULL,        -- heure locale (Europe/Paris), ISO 8601 sans fuseau
    lat                REAL NOT NULL,        -- nœud de la grille, arrondi à 4 décimales
    lon                REAL NOT NULL,
    wind_speed_10m     REAL,                 -- km/h
    wind_gusts_10m     REAL,                 -- km/h
    wind_direction_10m REAL,                 -- °
    precipitation      REAL,                 -- mm
    cape               REAL,                 -- J/kg
    weather_code       REAL,                 -- code WMO
    PRIMARY KEY (ts, lat, lon)
) WITHOUT ROWID;

-- Journal des mises à jour (une ligne par appel réussi ou échoué)
CREATE TABLE IF NOT EXISTS meteo_maj (
    id        INTEGER PRIMARY KEY,
    run_at    TEXT NOT NULL,
    debut     TEXT NOT NULL,                 -- jours demandés (AAAA-MM-JJ)
    fin       TEXT NOT NULL,
    nature    TEXT NOT NULL CHECK (nature IN ('recent', 'historique')),
    points    INTEGER NOT NULL,
    lignes    INTEGER NOT NULL,
    modele    TEXT NOT NULL,
    statut    TEXT NOT NULL CHECK (statut IN ('ok', 'erreur')),
    message   TEXT NOT NULL DEFAULT ''
);
