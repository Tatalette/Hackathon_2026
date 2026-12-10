-- 005 : groupes électrogènes de secours rattachés aux postes HTB.

CREATE TABLE IF NOT EXISTS groupe_electrogene (
    id              TEXT PRIMARY KEY,
    poste_htb_id    TEXT NOT NULL,
    nom             TEXT NOT NULL,
    puissance_kw    REAL NOT NULL,
    type_carburant  TEXT NOT NULL CHECK (type_carburant IN ('diesel', 'gaz', 'fioul')),
    autonomie_h     REAL NOT NULL,
    mobile          INTEGER NOT NULL DEFAULT 0,     -- 1 = déplaçable, 0 = fixe
    etat            TEXT NOT NULL DEFAULT 'disponible' CHECK (etat IN ('disponible', 'en_marche', 'maintenance', 'hors_service')),
    lat             REAL,
    lon             REAL
);

CREATE INDEX IF NOT EXISTS idx_ge_poste ON groupe_electrogene(poste_htb_id);
