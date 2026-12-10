-- 003 : vues prêtes à l'emploi, pour exploiter la base directement en SQL.

-- Lignes avec les coordonnées de leurs extrémités et leur nombre de contraintes
DROP VIEW IF EXISTS v_lignes;
CREATE VIEW v_lignes AS
SELECT l.id, l.liaison, l.circuit, l.tension_kv,
       l.poste_a, pa.lat AS lat_a, pa.lon AS lon_a,
       l.poste_b, pb.lat AS lat_b, pb.lon AS lon_b,
       (SELECT COUNT(*) FROM contrainte c WHERE c.ligne_id = l.id) AS nb_contraintes
FROM ligne l
JOIN poste pa ON pa.id = l.poste_a
JOIN poste pb ON pb.id = l.poste_b;

-- Périodes d'indisponibilité reconstituées à partir des séries horaires (îlots d'heures consécutives à 0),
-- avec leur origine : 'evenement' si un événement du planning les couvre, sinon 'serie' (fortuit)
DROP VIEW IF EXISTS v_indisponibilites;
CREATE VIEW v_indisponibilites AS
WITH heures AS (
    SELECT source, ligne_id, ts,
           CAST(ROUND(julianday(ts) * 24) AS INTEGER)
             - ROW_NUMBER() OVER (PARTITION BY source, ligne_id ORDER BY ts) AS ilot
    FROM dispo WHERE valeur = 0
), periodes AS (
    SELECT source, ligne_id, MIN(ts) AS debut, MAX(ts) AS fin, COUNT(*) AS nb_heures
    FROM heures GROUP BY source, ligne_id, ilot
)
SELECT p.*,
       CASE WHEN EXISTS (SELECT 1 FROM evenement e WHERE e.ligne_id = p.ligne_id
                         AND e.debut <= p.debut AND p.fin <= e.fin) THEN 'evenement' ELSE 'serie' END AS origine
FROM periodes p;

-- Toutes les indisponibilités connues : séries + consignations manuelles
DROP VIEW IF EXISTS v_indisponibilites_toutes;
CREATE VIEW v_indisponibilites_toutes AS
SELECT source, ligne_id AS element_id, 'ligne' AS element_type, debut, fin, origine, '' AS motif
FROM v_indisponibilites
UNION ALL
SELECT CASE WHEN substr(debut, 1, 4) = '2025' THEN 'histo' ELSE 'prev' END, element_id, element_type,
       debut, fin, 'manuel', motif
FROM consignation_manuelle;

-- Jours où plusieurs lignes sont hors service en même temps (risque de travaux simultanés)
DROP VIEW IF EXISTS v_chantiers_simultanes;
CREATE VIEW v_chantiers_simultanes AS
SELECT source, date(ts) AS jour, COUNT(DISTINCT ligne_id) AS nb_lignes,
       GROUP_CONCAT(DISTINCT ligne_id) AS lignes
FROM dispo WHERE valeur = 0
GROUP BY source, date(ts)
HAVING COUNT(DISTINCT ligne_id) >= 2;

-- Par poste : consommation max par saison, capacité de reprise et marge (reprise - conso max)
DROP VIEW IF EXISTS v_postes_secours;
CREATE VIEW v_postes_secours AS
SELECT p.id AS poste,
       (SELECT MAX(mw) FROM conso_semaine c WHERE c.poste_id = p.id AND (c.semaine <= 13 OR c.semaine >= 44))
           AS conso_max_hiver_mw,
       (SELECT MAX(mw) FROM conso_semaine c WHERE c.poste_id = p.id AND c.semaine BETWEEN 14 AND 43)
           AS conso_max_ete_mw,
       (SELECT mw FROM limite_reprise r WHERE r.poste_id = p.id AND r.saison = 'hiver') AS reprise_hiver_mw,
       (SELECT mw FROM limite_reprise r WHERE r.poste_id = p.id AND r.saison = 'ete') AS reprise_ete_mw
FROM poste p
WHERE EXISTS (SELECT 1 FROM conso_semaine c WHERE c.poste_id = p.id);

DROP VIEW IF EXISTS v_postes_secours_marge;
CREATE VIEW v_postes_secours_marge AS
SELECT *, ROUND(reprise_hiver_mw - conso_max_hiver_mw, 2) AS marge_hiver_mw,
          ROUND(reprise_ete_mw - conso_max_ete_mw, 2) AS marge_ete_mw
FROM v_postes_secours;
