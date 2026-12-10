-- 002 : données nécessaires au calcul des tensions (répartition de charge) et à la reprise par bouclage.

-- Consigne de tension du jeu de barres (régleur en charge du transformateur HTB/HTA), en p.u.
ALTER TABLE poste_hta ADD COLUMN consigne_pu REAL NOT NULL DEFAULT 1.03;

-- Caractéristiques électriques des tronçons (déduites de la section, du matériau et de la pose)
ALTER TABLE ligne_hta ADD COLUMN ordre INTEGER;              -- rang depuis le poste source (1 = tête de départ)
ALTER TABLE ligne_hta ADD COLUMN resistance_ohm REAL;
ALTER TABLE ligne_hta ADD COLUMN reactance_ohm REAL;
ALTER TABLE ligne_hta ADD COLUMN intensite_max_a REAL;

-- Puissance appelée à la pointe annuelle par chaque poste de distribution
ALTER TABLE poste_distribution ADD COLUMN pointe_kw REAL;

-- Bouclages : liaisons entre deux départs, NORMALEMENT OUVERTES, fermées pour réalimenter après une perte
CREATE TABLE IF NOT EXISTS bouclage_hta (
    id              TEXT PRIMARY KEY,
    noeud_a         TEXT NOT NULL,
    depart_a        TEXT NOT NULL REFERENCES depart_hta(id),
    noeud_b         TEXT NOT NULL,
    depart_b        TEXT NOT NULL REFERENCES depart_hta(id),
    longueur_km     REAL NOT NULL,
    section_mm2     REAL NOT NULL,
    materiau        TEXT NOT NULL,
    aerien          INTEGER NOT NULL DEFAULT 1,
    resistance_ohm  REAL NOT NULL,
    reactance_ohm   REAL NOT NULL,
    intensite_max_a REAL NOT NULL
);

-- Consommation de la semaine rapportée à la pointe annuelle, par poste HTB (repris de la base HTB)
CREATE TABLE IF NOT EXISTS facteur_semaine_hta (
    poste_htb_id TEXT NOT NULL,
    semaine      INTEGER NOT NULL CHECK (semaine BETWEEN 1 AND 53),
    facteur      REAL NOT NULL,
    PRIMARY KEY (poste_htb_id, semaine)
);

-- Résultats du calcul : un tronçon peut être hors tension (aval d'une coupure) ou réalimenté en secours
ALTER TABLE etat_ligne_hta ADD COLUMN alimentee INTEGER NOT NULL DEFAULT 1;
ALTER TABLE etat_ligne_hta ADD COLUMN tension_pu REAL;          -- à l'extrémité du tronçon
ALTER TABLE etat_ligne_hta ADD COLUMN en_secours INTEGER NOT NULL DEFAULT 0;

-- Conséquences calculées des incidents
ALTER TABLE incident_hta ADD COLUMN clients_realimentes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE incident_hta ADD COLUMN bouclage_id TEXT;
