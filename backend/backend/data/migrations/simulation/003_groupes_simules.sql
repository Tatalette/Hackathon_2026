-- simulation.db / 003 : groupes électrogènes du réseau du mode simulation (réels copiés et
-- fictifs). Chaque groupe est gardé tel quel (JSON), dans l'ordre d'affichage.
CREATE TABLE IF NOT EXISTS sim_groupe (
    ordre        INTEGER NOT NULL,
    id           TEXT PRIMARY KEY,
    donnees_json TEXT NOT NULL
);
