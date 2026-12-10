-- 004 : position de l'extrémité de chaque tronçon (l'origine est le poste source ou l'extrémité du
-- tronçon précédent), pour croiser le réseau HTA avec la météo et pour l'affichage.
ALTER TABLE ligne_hta ADD COLUMN extremite_lat REAL;
ALTER TABLE ligne_hta ADD COLUMN extremite_lon REAL;
