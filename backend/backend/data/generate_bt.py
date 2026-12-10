"""Génération de données fictives pour le réseau moyenne tension (HTA, 20 kV) de Corse.

Crée la base ``data/bt.db`` avec un réseau HTA réaliste rattaché aux postes HTB existants :
- Postes sources HTA (transformateurs HTB/HTA) par poste HTB
- Départs HTA par poste source
- Lignes (tronçons) HTA par départ
- Postes de distribution HTA/BT raccordés sur les lignes
- Séries temporelles d'état (charge, puissance, tension) sur 7 jours
- Incidents aléatoires

Usage : ``uv run python -c "from backend.data.generate_bt import peupler_base; peupler_base()"``
"""

from __future__ import annotations

import math
import random
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

from .db import appliquer_migrations, connecter

SEED = 2026
DATA_DIR = Path(__file__).resolve().parents[2] / "data"

POSTES_HTB_CORSE = [
    ("Poste01", 42.70, 9.45),
    ("Poste02", 42.57, 8.76),
    ("Poste03", 41.92, 8.74),
    ("Poste04", 42.31, 9.15),
    ("Poste05", 41.59, 9.28),
    ("Poste06", 41.39, 9.16),
    ("Poste07", 42.64, 8.94),
    ("Poste08", 41.68, 8.90),
    ("Poste09", 41.62, 8.98),
    ("Poste10", 42.02, 9.41),
    ("Poste11", 42.10, 9.51),
    ("Poste12", 42.68, 9.30),
    ("Poste13", 42.96, 9.42),
    ("Poste14", 42.45, 9.20),
    ("Poste15", 41.75, 9.10),
    ("Poste16", 42.15, 8.90),
    ("Poste17", 41.85, 9.30),
    ("Poste18", 42.50, 9.00),
    ("Poste19", 42.80, 9.20),
    ("Poste20", 41.50, 9.15),
    ("Poste21", 42.35, 9.35),
    ("Poste22", 41.95, 8.60),
    ("Poste23", 42.60, 9.10),
    ("Poste24", 42.25, 8.80),
    ("Poste25", 41.70, 8.75),
    ("Poste26", 42.00, 9.00),
    ("Poste27", 42.42, 9.45),
]

TYPES_ZONE = ["urbain", "rural", "montagne"]
MATERIAUX = ["cuivre", "aluminium"]
REGIMES_NEUTRE = ["compense", "impédant", "isolé"]
TYPES_POSTE_DISTRIB = ["cabine", "pylone", "prefabrique", "souterrain"]
CAUSES_INCIDENT = [
    "surcharge", "defaut_isolement", "chute_arbre",
    "intemperie", "vieillissement", "tiers",
    "defaut_cable", "feu_vegetation", "inconnu",
]

PROFIL_CHARGE_HORAIRE = [
    0.30, 0.25, 0.22, 0.20, 0.22, 0.28, 0.45, 0.65,
    0.72, 0.68, 0.65, 0.62, 0.70, 0.65, 0.62, 0.64,
    0.70, 0.82, 0.95, 1.00, 0.92, 0.75, 0.55, 0.40,
]


def _jitter(val: float, amplitude: float, rng: random.Random) -> float:
    return val + rng.uniform(-amplitude, amplitude)


def generer_postes_hta(rng: random.Random) -> list[dict]:
    postes = []
    for poste_id, lat, lon in POSTES_HTB_CORSE:
        nb = rng.randint(1, 3)
        for i in range(1, nb + 1):
            pid = f"PHTA-{poste_id}-{i:02d}"
            tension = rng.choice([15, 20, 20, 20])
            puissance = rng.choice([10, 20, 36, 40, 63])
            postes.append({
                "id": pid,
                "poste_htb_id": poste_id,
                "tension_kv": tension,
                "puissance_mva": puissance,
                "lat": round(_jitter(lat, 0.008, rng), 5),
                "lon": round(_jitter(lon, 0.008, rng), 5),
            })
    return postes


def generer_departs(postes_hta: list[dict], rng: random.Random) -> list[dict]:
    departs = []
    for ps in postes_hta:
        nb = rng.randint(2, 8)
        for i in range(1, nb + 1):
            did = f"DEP-{ps['id']}-{i:02d}"
            zone = rng.choices(TYPES_ZONE, weights=[30, 50, 20])[0]
            longueur_km = {
                "urbain": rng.uniform(2, 12),
                "rural": rng.uniform(8, 35),
                "montagne": rng.uniform(15, 60),
            }[zone]
            nb_postes = {
                "urbain": rng.randint(10, 60),
                "rural": rng.randint(5, 30),
                "montagne": rng.randint(3, 15),
            }[zone]
            regime = rng.choices(REGIMES_NEUTRE, weights=[70, 20, 10])[0]
            departs.append({
                "id": did,
                "poste_hta_id": ps["id"],
                "nom": f"Départ HTA {zone[:3].upper()} {did[-5:]}",
                "longueur_km": round(longueur_km, 2),
                "nb_postes_distribution": nb_postes,
                "type_zone": zone,
                "regime_neutre": regime,
            })
    return departs


def generer_lignes(departs: list[dict], postes_hta_dict: dict, rng: random.Random) -> list[dict]:
    lignes = []
    lid_counter = 0
    for dep in departs:
        ps = postes_hta_dict[dep["poste_hta_id"]]
        nb_troncons = rng.randint(3, 12)
        lat, lon = ps["lat"], ps["lon"]
        tension = ps["tension_kv"]
        for j in range(1, nb_troncons + 1):
            lid_counter += 1
            lid = f"LHTA-{lid_counter:06d}"
            orig = f"N-{dep['id']}-{j - 1:02d}" if j > 1 else ps["id"]
            extr = f"N-{dep['id']}-{j:02d}"
            longueur_km = dep["longueur_km"] / nb_troncons * rng.uniform(0.5, 1.5)
            section = rng.choice([54.6, 75.5, 117, 148, 228, 288])
            capacite_mva = section * tension * math.sqrt(3) / 1000 * rng.uniform(0.003, 0.005)
            angle = rng.uniform(0, 2 * math.pi)
            dist_deg = longueur_km / 111
            lat = round(lat + dist_deg * math.cos(angle), 5)
            lon = round(lon + dist_deg * math.sin(angle), 5)
            aerien = 1 if dep["type_zone"] != "urbain" or rng.random() < 0.2 else 0
            lignes.append({
                "id": lid,
                "depart_id": dep["id"],
                "origine": orig,
                "extremite": extr,
                "longueur_km": round(longueur_km, 3),
                "section_mm2": section,
                "materiau": rng.choices(MATERIAUX, weights=[30, 70])[0],
                "aerien": aerien,
                "tension_kv": tension,
                "capacite_mva": round(capacite_mva, 2),
                "annee_pose": rng.randint(1970, 2024),
                "_lat": lat,
                "_lon": lon,
            })
    return lignes


def generer_postes_distribution(lignes: list[dict], departs_dict: dict, rng: random.Random) -> list[dict]:
    postes = []
    pid = 0
    for lig in lignes:
        dep = departs_dict[lig["depart_id"]]
        nb_troncons = sum(1 for l2 in lignes if l2["depart_id"] == dep["id"])
        nb_par_troncon = max(1, dep["nb_postes_distribution"] // nb_troncons)
        nb_par_troncon = rng.randint(max(0, nb_par_troncon - 1), nb_par_troncon + 2)
        for _ in range(nb_par_troncon):
            pid += 1
            zone = dep["type_zone"]
            tp = {
                "urbain": rng.choices(TYPES_POSTE_DISTRIB, weights=[40, 5, 30, 25])[0],
                "rural": rng.choices(TYPES_POSTE_DISTRIB, weights=[20, 50, 20, 10])[0],
                "montagne": rng.choices(TYPES_POSTE_DISTRIB, weights=[10, 60, 25, 5])[0],
            }[zone]
            puissance = rng.choice([100, 160, 250, 400, 630, 1000])
            nb_clients = {
                "urbain": rng.randint(30, 200),
                "rural": rng.randint(10, 80),
                "montagne": rng.randint(3, 30),
            }[zone]
            postes.append({
                "id": f"PD-{pid:06d}",
                "ligne_id": lig["id"],
                "type_poste": tp,
                "puissance_kva": puissance,
                "nb_clients_bt": nb_clients,
                "lat": round(_jitter(lig["_lat"], 0.003, rng), 5),
                "lon": round(_jitter(lig["_lon"], 0.003, rng), 5),
            })
    return postes


def generer_etats(lignes: list[dict], rng: random.Random, jours: int = 7) -> list[dict]:
    etats = []
    debut = datetime(2027, 3, 10, 0, 0)
    for lig in lignes:
        vieux = (lig.get("annee_pose") or 2000) < 1985
        base_charge = rng.uniform(25, 60) if not vieux else rng.uniform(45, 80)
        cap = lig["capacite_mva"]
        tension_nom = lig["tension_kv"]
        for d in range(jours):
            for h in range(24):
                ts = (debut + timedelta(days=d, hours=h)).strftime("%Y-%m-%dT%H:%M")
                profil = PROFIL_CHARGE_HORAIRE[h]
                bruit = rng.gauss(0, 2.5)
                charge = max(0, min(115, base_charge * profil + bruit))
                dispo = 1
                if rng.random() < 0.001:
                    dispo = 0
                    charge = 0
                puissance_mw = round(charge / 100 * cap, 3)
                chute_pct = charge * 0.001 * lig["longueur_km"]
                tension = round(tension_nom * (1 - chute_pct / 100) + rng.gauss(0, 0.1), 2)
                intensite = round(puissance_mw * 1000 / (math.sqrt(3) * tension) if tension > 0 and dispo else 0, 1)
                etats.append({
                    "ts": ts,
                    "ligne_id": lig["id"],
                    "disponible": dispo,
                    "charge_pct": round(charge, 1),
                    "puissance_mw": puissance_mw,
                    "intensite_a": intensite,
                    "tension_kv": tension,
                })
    return etats


def generer_incidents(lignes: list[dict], rng: random.Random, jours: int = 7) -> list[dict]:
    incidents = []
    debut = datetime(2027, 3, 10, 0, 0)
    iid = 0
    for lig in lignes:
        proba_base = 0.025
        if lig.get("aerien"):
            proba_base *= 2.5
        if (lig.get("annee_pose") or 2000) < 1985:
            proba_base *= 1.8
        if lig.get("longueur_km", 0) > 5:
            proba_base *= 1.3
        if rng.random() < proba_base:
            iid += 1
            jour = rng.randint(0, jours - 1)
            heure = rng.randint(0, 23)
            dt_debut = debut + timedelta(days=jour, hours=heure)
            duree = rng.uniform(20, 600)
            dt_fin = dt_debut + timedelta(minutes=duree)
            cause = rng.choices(CAUSES_INCIDENT,
                                weights=[8, 12, 20, 18, 12, 8, 10, 8, 4])[0]
            nb_clients_coupes = rng.randint(10, 500)
            incidents.append({
                "id": iid,
                "ligne_id": lig["id"],
                "debut": dt_debut.strftime("%Y-%m-%dT%H:%M"),
                "fin": dt_fin.strftime("%Y-%m-%dT%H:%M"),
                "cause": cause,
                "clients_coupes": nb_clients_coupes,
                "duree_min": round(duree, 1),
            })
    return incidents


def peupler_base(chemin_db: Path | None = None) -> Path:
    chemin_db = chemin_db or DATA_DIR / "bt.db"
    rng = random.Random(SEED)

    cx = connecter(chemin_db)
    appliquer_migrations(cx, "bt")

    postes_hta = generer_postes_hta(rng)
    ps_dict = {p["id"]: p for p in postes_hta}
    departs = generer_departs(postes_hta, rng)
    dep_dict = {d["id"]: d for d in departs}
    lignes = generer_lignes(departs, ps_dict, rng)
    postes_distrib = generer_postes_distribution(lignes, dep_dict, rng)
    etats = generer_etats(lignes, rng)
    incidents = generer_incidents(lignes, rng)

    cx.execute("DELETE FROM incident_hta")
    cx.execute("DELETE FROM etat_ligne_hta")
    cx.execute("DELETE FROM poste_distribution")
    cx.execute("DELETE FROM ligne_hta")
    cx.execute("DELETE FROM depart_hta")
    cx.execute("DELETE FROM poste_hta")

    cx.executemany(
        "INSERT INTO poste_hta VALUES (:id, :poste_htb_id, :tension_kv, :puissance_mva, :lat, :lon)",
        postes_hta,
    )
    cx.executemany(
        "INSERT INTO depart_hta VALUES (:id, :poste_hta_id, :nom, :longueur_km, :nb_postes_distribution, :type_zone, :regime_neutre)",
        departs,
    )
    cx.executemany(
        "INSERT INTO ligne_hta VALUES (:id, :depart_id, :origine, :extremite, :longueur_km, :section_mm2, :materiau, :aerien, :tension_kv, :capacite_mva, :annee_pose)",
        [{k: v for k, v in lig.items() if not k.startswith("_")} for lig in lignes],
    )
    cx.executemany(
        "INSERT INTO poste_distribution VALUES (:id, :ligne_id, :type_poste, :puissance_kva, :nb_clients_bt, :lat, :lon)",
        postes_distrib,
    )
    cx.executemany(
        "INSERT INTO etat_ligne_hta VALUES (:ts, :ligne_id, :disponible, :charge_pct, :puissance_mw, :intensite_a, :tension_kv)",
        etats,
    )
    cx.executemany(
        "INSERT INTO incident_hta VALUES (:id, :ligne_id, :debut, :fin, :cause, :clients_coupes, :duree_min)",
        incidents,
    )
    cx.commit()

    nb = {
        "postes_hta": len(postes_hta),
        "departs": len(departs),
        "lignes": len(lignes),
        "postes_distribution": len(postes_distrib),
        "etats": len(etats),
        "incidents": len(incidents),
    }
    print(f"Base HTA créée : {chemin_db}")
    for k, v in nb.items():
        print(f"  {k:25s} : {v:>8,}")

    cx.close()
    return chemin_db


if __name__ == "__main__":
    peupler_base()
