-- 001 : schéma de la base moyenne tension (HTA) — lignes 15/20 kV en aval des postes HTB.

-- Poste source HTA rattaché à un poste HTB (transformateur HTB/HTA)
CREATE TABLE IF NOT EXISTS poste_hta (
    id           TEXT PRIMARY KEY,
    poste_htb_id TEXT NOT NULL,       -- poste HTB d'alimentation (référence logique, pas FK car base séparée)
    tension_kv   REAL NOT NULL DEFAULT 20,
    puissance_mva REAL NOT NULL,
    lat          REAL,
    lon          REAL
);

-- Départ HTA issu d'un poste source
CREATE TABLE IF NOT EXISTS depart_hta (
    id                TEXT PRIMARY KEY,
    poste_hta_id      TEXT NOT NULL REFERENCES poste_hta(id),
    nom               TEXT NOT NULL,
    longueur_km       REAL NOT NULL,
    nb_postes_distribution INTEGER NOT NULL,  -- postes HTA/BT desservis
    type_zone         TEXT NOT NULL CHECK (type_zone IN ('urbain', 'rural', 'montagne')),
    regime_neutre     TEXT NOT NULL DEFAULT 'compense' CHECK (regime_neutre IN ('compense', 'impédant', 'isolé'))
);

-- Tronçon de ligne HTA (entre deux nœuds du départ)
CREATE TABLE IF NOT EXISTS ligne_hta (
    id           TEXT PRIMARY KEY,
    depart_id    TEXT NOT NULL REFERENCES depart_hta(id),
    origine      TEXT NOT NULL,
    extremite    TEXT NOT NULL,
    longueur_km  REAL NOT NULL,
    section_mm2  REAL NOT NULL,
    materiau     TEXT NOT NULL CHECK (materiau IN ('cuivre', 'aluminium')),
    aerien       INTEGER NOT NULL DEFAULT 1,  -- 1 = aérien, 0 = souterrain
    tension_kv   REAL NOT NULL DEFAULT 20,
    capacite_mva REAL NOT NULL,
    annee_pose   INTEGER
);

-- Poste de distribution HTA/BT raccordé sur une ligne HTA
CREATE TABLE IF NOT EXISTS poste_distribution (
    id           TEXT PRIMARY KEY,
    ligne_id     TEXT NOT NULL REFERENCES ligne_hta(id),
    type_poste   TEXT NOT NULL CHECK (type_poste IN ('cabine', 'pylone', 'prefabrique', 'souterrain')),
    puissance_kva REAL NOT NULL,
    nb_clients_bt INTEGER NOT NULL DEFAULT 0,
    lat          REAL,
    lon          REAL
);

-- État d'une ligne HTA à un instant (disponibilité, charge)
CREATE TABLE IF NOT EXISTS etat_ligne_hta (
    ts           TEXT NOT NULL,
    ligne_id     TEXT NOT NULL REFERENCES ligne_hta(id),
    disponible   INTEGER NOT NULL DEFAULT 1,
    charge_pct   REAL,                    -- taux de charge en % de la capacité
    puissance_mw REAL,                    -- puissance transitée
    intensite_a  REAL,
    tension_kv   REAL,                    -- tension mesurée
    PRIMARY KEY (ts, ligne_id)
) WITHOUT ROWID;

-- Incidents / coupures sur le réseau HTA
CREATE TABLE IF NOT EXISTS incident_hta (
    id           INTEGER PRIMARY KEY,
    ligne_id     TEXT NOT NULL REFERENCES ligne_hta(id),
    debut        TEXT NOT NULL,
    fin          TEXT,                     -- NULL = en cours
    cause        TEXT NOT NULL CHECK (cause IN ('surcharge', 'defaut_isolement', 'chute_arbre',
                                                 'intemperie', 'vieillissement', 'tiers',
                                                 'defaut_cable', 'feu_vegetation', 'inconnu')),
    clients_coupes INTEGER NOT NULL DEFAULT 0,
    duree_min    REAL
);

CREATE INDEX IF NOT EXISTS idx_etat_ligne_hta_ts ON etat_ligne_hta(ts);
CREATE INDEX IF NOT EXISTS idx_incident_hta_periode ON incident_hta(debut, fin);
CREATE INDEX IF NOT EXISTS idx_ligne_hta_depart ON ligne_hta(depart_id);
CREATE INDEX IF NOT EXISTS idx_poste_distribution_ligne ON poste_distribution(ligne_id);
