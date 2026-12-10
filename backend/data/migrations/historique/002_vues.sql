-- historique.db / 002 : vues d'exploitation du passé.

-- Incidents reconstitués (îlots d'heures consécutives à 0)
DROP VIEW IF EXISTS v_indisponibilites;
CREATE VIEW v_indisponibilites AS
WITH heures AS (
    SELECT ligne_id, ts,
           CAST(ROUND(julianday(ts) * 24) AS INTEGER)
             - ROW_NUMBER() OVER (PARTITION BY ligne_id ORDER BY ts) AS ilot
    FROM dispo WHERE valeur = 0
)
SELECT ligne_id, MIN(ts) AS debut, MAX(ts) AS fin, COUNT(*) AS nb_heures
FROM heures GROUP BY ligne_id, ilot;

-- Statistiques d'indisponibilité par ligne sur l'année
DROP VIEW IF EXISTS v_statistiques_lignes;
CREATE VIEW v_statistiques_lignes AS
SELECT ligne_id, COUNT(*) AS nb_incidents, SUM(nb_heures) AS heures_hors_service,
       ROUND(100.0 * SUM(nb_heures) / 8760, 2) AS taux_indisponibilite_pct, MAX(nb_heures) AS plus_long_h
FROM v_indisponibilites GROUP BY ligne_id;

-- Transit moyen et maximal par ligne (heures en service)
DROP VIEW IF EXISTS v_transits_lignes;
CREATE VIEW v_transits_lignes AS
SELECT ligne_id, ROUND(AVG(mw), 2) AS transit_moyen_mw, ROUND(MAX(mw), 2) AS transit_max_mw
FROM transit WHERE mw > 0 GROUP BY ligne_id;

-- Jours avec plusieurs lignes hors service en même temps
DROP VIEW IF EXISTS v_jours_multi_incidents;
CREATE VIEW v_jours_multi_incidents AS
SELECT date(ts) AS jour, COUNT(DISTINCT ligne_id) AS nb_lignes, GROUP_CONCAT(DISTINCT ligne_id) AS lignes
FROM dispo WHERE valeur = 0 GROUP BY date(ts) HAVING COUNT(DISTINCT ligne_id) >= 2;
