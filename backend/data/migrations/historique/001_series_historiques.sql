-- historique.db / 001 : séries horaires du passé (2025), séparées de la base principale.
-- Base en lecture seule pour l'API ; rechargée uniquement à l'import de l'Excel.
CREATE TABLE IF NOT EXISTS dispo (
    ts       TEXT NOT NULL,
    ligne_id TEXT NOT NULL,                -- référence ligne(id) de la base principale
    source   TEXT NOT NULL CHECK (source = 'histo'),
    valeur   INTEGER NOT NULL,
    PRIMARY KEY (source, ts, ligne_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS transit (
    ts       TEXT NOT NULL,
    ligne_id TEXT NOT NULL,
    mw       REAL NOT NULL,
    PRIMARY KEY (ts, ligne_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS import_log (
    id      INTEGER PRIMARY KEY,
    run_at  TEXT NOT NULL,
    fichier TEXT NOT NULL,
    sha256  TEXT NOT NULL,
    message TEXT NOT NULL
);
