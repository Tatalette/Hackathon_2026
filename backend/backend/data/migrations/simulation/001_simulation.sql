-- simulation.db / 001 : scénarios de catastrophe, trajets des équipes, cache météo.
-- SEULE base dans laquelle l'API a le droit d'écrire.
CREATE TABLE IF NOT EXISTS scenario (
    id           INTEGER PRIMARY KEY,
    nom          TEXT NOT NULL,
    type         TEXT NOT NULL CHECK (type IN ('tempete', 'incendie', 'inondation')),
    date_heure   TEXT NOT NULL,              -- ISO 8601, heure étudiée
    centre_lat   REAL NOT NULL,
    centre_lon   REAL NOT NULL,
    rayon_km     REAL NOT NULL CHECK (rayon_km > 0),
    intensite    REAL,                       -- rafales (km/h) pour une tempête ; NULL sinon
    mode_meteo   TEXT NOT NULL CHECK (mode_meteo IN ('reel', 'simule')),
    auteur       TEXT NOT NULL DEFAULT '',
    cree_le      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

-- Ouvrages mis hors service par le scénario, avec la raison
CREATE TABLE IF NOT EXISTS scenario_ouvrage (
    scenario_id  INTEGER NOT NULL REFERENCES scenario(id) ON DELETE CASCADE,
    element_type TEXT NOT NULL,              -- ligne | jeu_de_barres
    element_id   TEXT NOT NULL,
    raison       TEXT NOT NULL,              -- ex. "rafales 142 km/h > seuil 110 km/h"
    valeur       REAL,
    PRIMARY KEY (scenario_id, element_type, element_id)
);

-- Résultat de l'analyse N-1 (JSON complet, pour relire un scénario sans recalcul)
CREATE TABLE IF NOT EXISTS scenario_resultat (
    scenario_id  INTEGER PRIMARY KEY REFERENCES scenario(id) ON DELETE CASCADE,
    resume_json  TEXT NOT NULL,
    analyse_json TEXT NOT NULL,
    calcule_le   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
);

-- Temps d'accès des équipes d'intervention aux postes coupés
CREATE TABLE IF NOT EXISTS trajet (
    scenario_id  INTEGER NOT NULL REFERENCES scenario(id) ON DELETE CASCADE,
    poste_id     TEXT NOT NULL,
    depart       TEXT NOT NULL,              -- centre d'intervention de départ
    distance_km  REAL NOT NULL,
    duree_min    REAL NOT NULL,
    zone_sinistree INTEGER NOT NULL DEFAULT 0, -- 1 si le poste est dans la zone (pénalité appliquée)
    source       TEXT NOT NULL,              -- osrm | estimation
    PRIMARY KEY (scenario_id, poste_id)
);

-- Cache des réponses météo (évite de réinterroger l'API)
CREATE TABLE IF NOT EXISTS meteo_cache (
    lat          REAL NOT NULL,
    lon          REAL NOT NULL,
    date_heure   TEXT NOT NULL,
    rafales_kmh  REAL,
    vent_kmh     REAL,
    precip_mm    REAL,
    source       TEXT NOT NULL,
    recupere_le  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime')),
    PRIMARY KEY (lat, lon, date_heure)
);


-- Vue : synthèse des scénarios
DROP VIEW IF EXISTS v_scenarios;
CREATE VIEW v_scenarios AS
SELECT s.id, s.nom, s.type, s.date_heure, s.rayon_km, s.intensite, s.mode_meteo,
       (SELECT COUNT(*) FROM scenario_ouvrage o WHERE o.scenario_id = s.id) AS nb_ouvrages_perdus,
       json_extract(r.resume_json, '$.nb_postes_coupes') AS nb_postes_coupes,
       json_extract(r.resume_json, '$.mw_coupes') AS mw_coupes,
       json_extract(r.resume_json, '$.deficit_mw') AS deficit_mw,
       (SELECT MAX(duree_min) FROM trajet t WHERE t.scenario_id = s.id) AS acces_max_min
FROM scenario s LEFT JOIN scenario_resultat r ON r.scenario_id = s.id;
