-- simulation.db / 002 : réseau HTB modifié dans le mode simulation de l'interface.
-- Copie complète (postes et lignes) remplacée à chaque enregistrement ; la base réelle n'est
-- jamais modifiée.
CREATE TABLE IF NOT EXISTS sim_poste (
    ordre        INTEGER NOT NULL,           -- ordre d'affichage
    id           TEXT PRIMARY KEY,
    nom          TEXT NOT NULL,
    lon          REAL NOT NULL,
    lat          REAL NOT NULL,
    is_source    INTEGER NOT NULL CHECK (is_source IN (0, 1))
);

CREATE TABLE IF NOT EXISTS sim_ligne (
    ordre        INTEGER NOT NULL,
    id           TEXT PRIMARY KEY,
    poste_a      TEXT NOT NULL REFERENCES sim_poste(id) ON DELETE CASCADE,
    poste_b      TEXT NOT NULL REFERENCES sim_poste(id) ON DELETE CASCADE,
    hors_service INTEGER CHECK (hors_service IN (0, 1)),  -- NULL : suit la timeline ; 1 / 0 : forcée
    origine_json TEXT                         -- propriétés de la ligne réelle copiée ; NULL si créée
);

-- Date du dernier enregistrement (une seule ligne)
CREATE TABLE IF NOT EXISTS sim_reseau_maj (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    enregistre_le TEXT NOT NULL
);
