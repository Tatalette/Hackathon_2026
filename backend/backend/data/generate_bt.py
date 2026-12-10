"""Génération d'un réseau HTA (15/20 kV) FICTIF sous les postes HTB, avec tensions calculées.

Le réseau est construit à partir de la base HTB (``data/htb.db``) : chaque poste HTB qui alimente
une consommation reçoit des postes sources HTA dimensionnés sur sa pointe réelle, et la courbe de
consommation hebdomadaire du poste module les charges. Tout le reste est inventé, mais
dimensionné comme le ferait un exploitant :

* chaque commune (table ``commune`` de la base principale) est rattachée au poste HTB alimenté le plus
  proche ; la pointe du poste est répartie entre ses communes au prorata de la population, et une
  grande commune est découpée en quartiers ;
* les départs relient des communes de proche en proche, du poste source vers la plus éloignée : chaque
  nœud est une commune, chaque départ se termine sur une commune et chaque commune est desservie ;
* sections choisies d'après le courant à transporter (marge pour les reprises en secours), puis
  renforcées tant que la tension en bout de départ est trop basse à la pointe ;
* bouclages normalement ouverts entre extrémités de départs voisins (réalimentation après incident) ;
* incidents aléatoires ; pendant un incident, le tronçon est hors service et l'état est recalculé
  (coupure de l'aval, puis reprise par bouclage si les tensions et courants le permettent).

Les tensions, courants et transits stockés sont issus du calcul de répartition (``core/hta.py``).

Usage : ``uv run python -c "from backend.data.generate_bt import peupler_base; peupler_base()"``
"""

from __future__ import annotations

import math
import random
import sqlite3
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from ..config import chemin, get_config
from ..core.hta import (
    CONDUCTEURS,
    LimitesHTA,
    ModeleHTA,
    analyser_perte,
    caracteristiques,
    etat_reseau,
    repartition,
)
from .bt_repository import construire_modele
from .db import appliquer_migrations, connecter

SEED = 2026
DEBUT = datetime(2027, 3, 10)
JOURS = 7

REGIMES_NEUTRE = ["compense", "impédant", "isolé"]
TYPES_POSTE_DISTRIB = ["cabine", "pylone", "prefabrique", "souterrain"]
CAUSES_INCIDENT = [
    "surcharge", "defaut_isolement", "chute_arbre",
    "intemperie", "vieillissement", "tiers",
    "defaut_cable", "feu_vegetation", "inconnu",
]
TYPES_CARBURANT = ["diesel", "gaz", "fioul"]
ETATS_GE = ["disponible", "disponible", "disponible", "en_marche", "maintenance", "hors_service"]
PUISSANCES_GE_KW = [200, 500, 800, 1000, 1500, 2000, 2500]
SECTIONS = sorted(CONDUCTEURS)
PUISSANCES_TRANSFO_MVA = (20, 36, 40, 63)
CHARGE_MAX_DIMENSIONNEMENT = 0.5   # à la pointe, un tronçon ne dépasse pas 50 % de son intensité max
U_MIN_DIMENSIONNEMENT_PU = 0.96    # renforcement des sections tant que la tension en bout est plus basse
DISTANCE_MAX_BOUCLAGE_KM = 10.0
COS_PHI = LimitesHTA().cos_phi


@dataclass(frozen=True)
class PosteHTB:
    id: str
    lat: float
    lon: float
    pointe_mw: float
    facteurs: dict[int, float]   # semaine -> conso / pointe


def lire_postes_htb(base_htb: Path) -> list[PosteHTB]:
    """Postes HTB qui alimentent une consommation, avec leur pointe et leur profil hebdomadaire."""
    if not base_htb.exists():
        raise FileNotFoundError(f"Base HTB absente : {base_htb}. Lancer d'abord : uv run python scripts/import_data.py")
    cx = sqlite3.connect(f"{base_htb.resolve().as_uri()}?mode=ro", uri=True)
    try:
        conso: dict[str, dict[int, float]] = {}
        for poste, semaine, mw in cx.execute("SELECT poste_id, semaine, mw FROM conso_semaine"):
            conso.setdefault(poste, {})[int(semaine)] = float(mw)
        postes = []
        for pid, lat, lon in cx.execute("SELECT id, lat, lon FROM poste WHERE lat IS NOT NULL ORDER BY id"):
            semaines = conso.get(pid)
            if not semaines or max(semaines.values()) <= 0:
                continue
            pointe = max(semaines.values())
            postes.append(PosteHTB(pid, lat, lon, pointe, {s: v / pointe for s, v in semaines.items()}))
        return postes
    finally:
        cx.close()


def _km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dy = (lat2 - lat1) * 111.0
    dx = (lon2 - lon1) * 111.0 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


def _deplacer(lat: float, lon: float, km: float, angle: float) -> tuple[float, float]:
    return (lat + km * math.cos(angle) / 111.0,
            lon + km * math.sin(angle) / (111.0 * math.cos(math.radians(lat))))


def _intensite(p_kw: float, u_kv: float) -> float:
    return p_kw / (math.sqrt(3) * u_kv * COS_PHI)


# ---------------------------------------------------------------------------------------------
# Topologie et dimensionnement
# ---------------------------------------------------------------------------------------------

def generer_postes_hta(postes_htb: list[PosteHTB], rng: random.Random) -> list[dict]:
    postes = []
    for htb in postes_htb:
        nb = min(3, max(1, math.ceil(htb.pointe_mw / 28)))
        part = htb.pointe_mw / nb
        tension = 20 if rng.random() < 0.9 else 15
        for i in range(1, nb + 1):
            puissance = next((p for p in PUISSANCES_TRANSFO_MVA if p * 0.7 >= part), PUISSANCES_TRANSFO_MVA[-1])
            lat, lon = _deplacer(htb.lat, htb.lon, rng.uniform(0.1, 0.6), rng.uniform(0, 2 * math.pi))
            postes.append({
                "id": f"PHTA-{htb.id}-{i:02d}", "poste_htb_id": htb.id, "tension_kv": tension,
                "puissance_mva": puissance, "lat": round(lat, 5), "lon": round(lon, 5),
                "consigne_pu": rng.choice([1.02, 1.03, 1.04]),
            })
    return postes


UNITE_MAX_KW = 3500.0       # au-delà, une commune est découpée en quartiers desservis par des départs distincts
DEPART_MAX_KW = 6000.0      # charge de pointe maximale d'un départ
DEPART_MAX_COMMUNES = 7
CHARGE_MIN_COMMUNE_KW = 40.0
DETOUR = 1.2                # longueur de ligne / distance à vol d'oiseau
ECART_MAX_KM = 12.0         # une commune plus éloignée de toutes celles d'un départ ouvre un nouveau départ


@dataclass(frozen=True)
class CommuneHTA:
    code_insee: str
    nom: str
    lat: float
    lon: float
    population: int
    surface_ha: float | None = None

    @property
    def zone(self) -> str:
        """Urbain, rural ou montagne d'après la densité (hab/km²)."""
        densite = self.population / (self.surface_ha / 100) if self.surface_ha else 0
        return "urbain" if densite >= 300 else "rural" if densite >= 25 else "montagne"


def lire_communes(base_htb: Path) -> list[CommuneHTA]:
    """Communes importées dans la base principale (scripts/import_communes.py)."""
    cx = sqlite3.connect(f"{base_htb.resolve().as_uri()}?mode=ro", uri=True)
    try:
        lignes = cx.execute("SELECT code_insee, nom, lat, lon, COALESCE(population, 0), surface_ha FROM commune "
                            "ORDER BY code_insee").fetchall()
    except sqlite3.OperationalError:
        lignes = []
    finally:
        cx.close()
    if not lignes:
        raise FileNotFoundError("Aucune commune dans la base principale. Lancer d'abord : "
                                "uv run python scripts/import_communes.py")
    return [CommuneHTA(*r) for r in lignes]


def generer_unites(communes: list[CommuneHTA], postes_htb: list[PosteHTB],
                   rng: random.Random) -> dict[str, list[dict]]:
    """Points de livraison par poste HTB : chaque commune est rattachée au poste alimenté le plus proche ;
    la pointe du poste est répartie entre ses communes au prorata de la population ; une grande commune
    est découpée en quartiers (un par tranche de ``UNITE_MAX_KW``)."""
    par_poste: dict[str, list[CommuneHTA]] = {p.id: [] for p in postes_htb}
    for c in communes:
        plus_proche = min(postes_htb, key=lambda p: (_km(c.lat, c.lon, p.lat, p.lon), p.id))
        par_poste[plus_proche.id].append(c)
    unites: dict[str, list[dict]] = {}
    for htb in postes_htb:
        rattachees = par_poste[htb.id]
        poids = {c.code_insee: max(c.population, 30) for c in rattachees}
        total = sum(poids.values()) or 1
        unites[htb.id] = []
        for c in rattachees:
            kw = max(CHARGE_MIN_COMMUNE_KW, htb.pointe_mw * 1000 * poids[c.code_insee] / total)
            n = math.ceil(kw / UNITE_MAX_KW)
            rayon = min(2.5, 0.4 * math.sqrt(n)) if n > 1 else 0.0  # km, étalement des quartiers
            for i in range(n):
                lat, lon = (_deplacer(c.lat, c.lon, rng.uniform(0.3, 1.0) * rayon, 2 * math.pi * i / n)
                            if n > 1 else (c.lat, c.lon))
                unites[htb.id].append({"commune": c, "kw": kw / n, "lat": lat, "lon": lon,
                                       "quartier": i + 1 if n > 1 else None})
    return unites


def _angle(lat0: float, lon0: float, lat: float, lon: float) -> float:
    return math.atan2((lon - lon0) * math.cos(math.radians(lat0)), lat - lat0)


def generer_departs_et_lignes(postes_hta: list[dict], unites: dict[str, list[dict]],
                              rng: random.Random) -> tuple[list[dict], list[dict], list[dict]]:
    """Départs reliant des communes de proche en proche, du poste source vers la plus éloignée.

    Chaque nœud est une commune (ou un quartier) : aucun départ ne se termine hors d'une commune, et
    chaque commune est sur au moins un départ.
    """
    departs, lignes, postes = [], [], []
    par_htb: dict[str, list[dict]] = {}
    for ps in postes_hta:
        par_htb.setdefault(ps["poste_htb_id"], []).append(ps)
    for htb_id, sources in par_htb.items():
        a_desservir = unites.get(htb_id, [])
        if not a_desservir:
            continue
        # Partage des communes entre les postes sources du même poste HTB, par secteur angulaire.
        lat0, lon0 = sources[0]["lat"], sources[0]["lon"]
        a_desservir = sorted(a_desservir, key=lambda u: _angle(lat0, lon0, u["lat"], u["lon"]))
        total, cumul, groupes = sum(u["kw"] for u in a_desservir), 0.0, [[] for _ in sources]
        for u in a_desservir:
            groupes[min(len(sources) - 1, int(cumul / total * len(sources)))].append(u)
            cumul += u["kw"]
        for ps, groupe in zip(sources, groupes, strict=True):
            # Secteurs : on balaie les communes par angle et on ferme un départ quand il est plein.
            groupe.sort(key=lambda u: _angle(ps["lat"], ps["lon"], u["lat"], u["lon"]))
            chaines, courant, charge = [], [], 0.0
            for u in groupe:
                isolee = courant and min(_km(u["lat"], u["lon"], v["lat"], v["lon"]) for v in courant) > ECART_MAX_KM
                if courant and (charge + u["kw"] > DEPART_MAX_KW or len(courant) >= DEPART_MAX_COMMUNES or isolee):
                    chaines.append(courant)
                    courant, charge = [], 0.0
                courant.append(u)
                charge += u["kw"]
            if courant:
                chaines.append(courant)
            for chaine in chaines:
                departs_ps = sum(1 for d in departs if d["poste_hta_id"] == ps["id"]) + 1
                did = f"DEP-{ps['id']}-{departs_ps:02d}"
                chaine.sort(key=lambda u: _km(ps["lat"], ps["lon"], u["lat"], u["lon"]))
                zone = max(chaine, key=lambda u: u["kw"])["commune"].zone
                lat, lon, noeud, longueur_tot = ps["lat"], ps["lon"], ps["id"], 0.0
                for j, u in enumerate(chaine, start=1):
                    c = u["commune"]
                    longueur = max(0.3, _km(lat, lon, u["lat"], u["lon"]) * DETOUR)
                    longueur_tot += longueur
                    annee = rng.randint(1970, 2024)
                    extremite = f"N-{did}-{j:02d}"
                    t = {
                        "id": "", "depart_id": did, "origine": noeud, "extremite": extremite,
                        "longueur_km": round(longueur, 3), "section_mm2": SECTIONS[0],
                        "materiau": "cuivre" if annee < 1985 and rng.random() < 0.5 else "aluminium",
                        "aerien": 1 if c.zone != "urbain" or rng.random() < 0.2 else 0,
                        "tension_kv": ps["tension_kv"], "annee_pose": annee, "ordre": j,
                        "commune_insee": c.code_insee,
                        "commune_nom": c.nom + (f" (quartier {u['quartier']})" if u["quartier"] else ""),
                        "extremite_lat": round(u["lat"], 5), "extremite_lon": round(u["lon"], 5),
                        "_lat": u["lat"], "_lon": u["lon"],
                    }
                    lignes.append(t)
                    postes += _postes_distribution(t, u["kw"], c, rng)
                    lat, lon, noeud = u["lat"], u["lon"], extremite
                departs.append({
                    "id": did, "poste_hta_id": ps["id"],
                    "nom": f"Départ HTA vers {chaine[-1]['commune'].nom}",
                    "longueur_km": round(longueur_tot, 2),
                    "nb_postes_distribution": sum(1 for p in postes if p["ligne_id"]["depart_id"] == did),
                    "type_zone": zone, "regime_neutre": rng.choices(REGIMES_NEUTRE, weights=[70, 20, 10])[0],
                })
    for n, lig in enumerate(lignes, start=1):
        lig["id"] = f"LHTA-{n:06d}"
    for n, pd_ in enumerate(postes, start=1):
        pd_["id"] = f"PD-{n:06d}"
        pd_["ligne_id"] = pd_["ligne_id"]["id"]
    return departs, lignes, postes


def _postes_distribution(troncon: dict, charge_kw: float, commune: CommuneHTA, rng: random.Random) -> list[dict]:
    """Postes HTA/BT d'une commune (ou d'un quartier) : chacun appelle 45 à 65 % de sa puissance, et le
    nombre de clients découle de la charge (1,8 à 3,2 kW par client à la pointe)."""
    zone, total, postes = commune.zone, 0.0, []
    while total < charge_kw or not postes:
        kva = rng.choice({"urbain": [250, 400, 630, 1000], "rural": [100, 160, 250, 400],
                          "montagne": [50, 100, 160, 250]}[zone])
        pointe = min(kva * rng.uniform(0.45, 0.65), max(charge_kw - total, 5.0))
        postes.append({
            "id": "", "ligne_id": troncon, "type_poste": rng.choices(TYPES_POSTE_DISTRIB, weights={
                "urbain": [40, 5, 30, 25], "rural": [20, 50, 20, 10], "montagne": [10, 60, 25, 5]}[zone])[0],
            "puissance_kva": kva, "nb_clients_bt": max(1, round(pointe / rng.uniform(1.8, 3.2))),
            "lat": round(troncon["_lat"] + rng.uniform(-0.003, 0.003), 5),
            "lon": round(troncon["_lon"] + rng.uniform(-0.003, 0.003), 5),
            "pointe_kw": round(pointe, 1), "commune_insee": commune.code_insee,
        })
        total += pointe
    return postes


def _appliquer_section(lig: dict, section: float) -> None:
    r, x, i_max = caracteristiques(section, lig["materiau"], bool(lig["aerien"]), lig["longueur_km"])
    lig.update(section_mm2=section, resistance_ohm=round(r, 5), reactance_ohm=round(x, 5),
               intensite_max_a=round(i_max, 1),
               capacite_mva=round(math.sqrt(3) * lig["tension_kv"] * i_max / 1000, 2))


def dimensionner(lignes: list[dict], postes_distrib: list[dict], postes_hta: dict[str, dict],
                 departs: dict[str, dict]) -> None:
    """Sections d'après le courant de pointe, puis renforcement jusqu'à une tension acceptable en bout."""
    charge_noeud: dict[str, float] = {}
    par_ligne = {lig["id"]: lig for lig in lignes}
    for p in postes_distrib:
        noeud = par_ligne[p["ligne_id"]]["extremite"]
        charge_noeud[noeud] = charge_noeud.get(noeud, 0.0) + p["pointe_kw"]
    par_depart: dict[str, list[dict]] = {}
    for lig in lignes:
        par_depart.setdefault(lig["depart_id"], []).append(lig)
    for dep_id, troncons in par_depart.items():
        troncons.sort(key=lambda t: t["ordre"])
        u_kv = troncons[0]["tension_kv"]
        aval = 0.0
        for t in reversed(troncons):
            aval += charge_noeud.get(t["extremite"], 0.0)
            i_requis = _intensite(aval, u_kv) / CHARGE_MAX_DIMENSIONNEMENT
            minimum = 148.0 if t["ordre"] == 1 else SECTIONS[0]
            section = next((s for s in SECTIONS if s >= minimum and caracteristiques(
                s, t["materiau"], bool(t["aerien"]), 1.0)[2] >= i_requis), SECTIONS[-1])
            _appliquer_section(t, section)
        ps = postes_hta[departs[dep_id]["poste_hta_id"]]
        for _ in range(60):
            modele = construire_modele([ps], [departs[dep_id]], troncons, [],
                                       [p for p in postes_distrib if par_ligne[p["ligne_id"]]["depart_id"] == dep_id])
            etat = repartition(modele.reseau, modele.reseau.charges_pointe_kw, modele.reseau.troncons.values())
            if (etat.u_min_pu() or 1.0) >= U_MIN_DIMENSIONNEMENT_PU:
                break
            # Renforce le tronçon qui cause la plus forte chute (R·I), s'il peut encore l'être.
            candidats = [t for t in troncons if t["section_mm2"] < SECTIONS[-1]]
            if not candidats:
                break
            pire = max(candidats, key=lambda t: t["resistance_ohm"] * etat.intensite_a.get(t["id"], 0.0))
            _appliquer_section(pire, SECTIONS[SECTIONS.index(pire["section_mm2"]) + 1])


def generer_bouclages(lignes: list[dict], departs: dict[str, dict], rng: random.Random) -> list[dict]:
    """Liaisons normalement ouvertes entre l'extrémité d'un départ et le nœud le plus proche d'un autre départ."""
    fins: dict[str, dict] = {}
    for lig in lignes:
        if lig["depart_id"] not in fins or lig["ordre"] > fins[lig["depart_id"]]["ordre"]:
            fins[lig["depart_id"]] = lig
    proba = {"urbain": 0.9, "rural": 0.7, "montagne": 0.4}
    bouclages, paires = [], set()
    for dep_id, fin in sorted(fins.items()):
        if rng.random() > proba[departs[dep_id]["type_zone"]]:
            continue
        candidats = [(round(_km(fin["_lat"], fin["_lon"], lig["_lat"], lig["_lon"]), 3), lig) for lig in lignes
                     if lig["depart_id"] != dep_id and lig["tension_kv"] == fin["tension_kv"]]
        candidats = [c for c in candidats if c[0] <= DISTANCE_MAX_BOUCLAGE_KM]
        if not candidats:
            continue
        distance, autre = min(candidats, key=lambda c: (c[0], c[1]["id"]))
        paire = tuple(sorted((dep_id, autre["depart_id"])))
        if paire in paires:
            continue
        paires.add(paire)
        longueur = max(0.3, distance * 1.25)
        section = 117.0 if departs[dep_id]["type_zone"] == "montagne" else 148.0
        r, x, i_max = caracteristiques(section, "aluminium", True, longueur)
        bouclages.append({
            "id": f"BCL-{len(bouclages) + 1:04d}", "noeud_a": fin["extremite"], "depart_a": dep_id,
            "noeud_b": autre["extremite"], "depart_b": autre["depart_id"], "longueur_km": round(longueur, 3),
            "section_mm2": section, "materiau": "aluminium", "aerien": 1, "resistance_ohm": round(r, 5),
            "reactance_ohm": round(x, 5), "intensite_max_a": round(i_max, 1),
        })
    return bouclages


# ---------------------------------------------------------------------------------------------
# Incidents et états horaires (calculés)
# ---------------------------------------------------------------------------------------------

def generer_incidents(lignes: list[dict], rng: random.Random, debut: datetime, jours: int) -> list[dict]:
    incidents = []
    for lig in lignes:
        proba = 0.025 * (2.5 if lig["aerien"] else 1) * (1.8 if lig["annee_pose"] < 1985 else 1)
        proba *= 1.3 if lig["longueur_km"] > 5 else 1
        if rng.random() >= proba:
            continue
        t0 = debut + timedelta(days=rng.randint(0, jours - 1), hours=rng.randint(0, 23), minutes=rng.randint(0, 59))
        duree = rng.uniform(20, 600)
        incidents.append({
            "id": len(incidents) + 1, "ligne_id": lig["id"], "debut": t0.strftime("%Y-%m-%dT%H:%M"),
            "fin": (t0 + timedelta(minutes=duree)).strftime("%Y-%m-%dT%H:%M"),
            "cause": rng.choices(CAUSES_INCIDENT, weights=[8, 12, 20, 18, 12, 8, 10, 8, 4])[0],
            "duree_min": round(duree, 1), "clients_coupes": 0, "clients_realimentes": 0, "bouclage_id": None,
        })
    return incidents


def hors_service_a(incidents: list[dict], heure: datetime) -> set[str]:
    """Tronçons touchés par un incident pendant l'heure commençant à ``heure``."""
    h0, h1 = heure.strftime("%Y-%m-%dT%H:%M"), (heure + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M")
    return {i["ligne_id"] for i in incidents if i["debut"] < h1 and i["fin"] > h0}


def completer_incidents(modele: ModeleHTA, incidents: list[dict], limites: LimitesHTA) -> None:
    """Clients coupés par l'incident, et clients réalimentés par bouclage (calculés au début de l'incident)."""
    for inc in incidents:
        instant = datetime.fromisoformat(inc["debut"]).replace(minute=0)
        autres = hors_service_a([i for i in incidents if i is not inc], instant)
        a = analyser_perte(modele.reseau, modele.charges(instant), inc["ligne_id"], limites, autres)
        inc["clients_coupes"] = a.clients(modele.reseau, a.noeuds_coupes_sans_reprise)
        inc["clients_realimentes"] = a.clients(modele.reseau, a.noeuds_realimentes)
        inc["bouclage_id"] = a.apres.bouclages_fermes[0] if a.noeuds_realimentes else None


def generer_etats(modele: ModeleHTA, lignes: list[dict], incidents: list[dict], limites: LimitesHTA,
                  debut: datetime, jours: int) -> list[tuple]:
    etats = []
    for h in range(jours * 24):
        instant = debut + timedelta(hours=h)
        charges = modele.charges(instant)
        hs = hors_service_a(incidents, instant)
        etat = etat_reseau(modele.reseau, charges, hs, limites)
        secours: set[str] = set()
        if hs:
            sans = etat_reseau(modele.reseau, charges, hs, limites, avec_reprise=False)
            secours = set(etat.tension_kv) - set(sans.tension_kv)
        ts = instant.strftime("%Y-%m-%dT%H:%M")
        for lig in lignes:
            ext, lid = lig["extremite"], lig["id"]
            i = etat.intensite_a.get(lid, 0.0)
            etats.append((
                ts, lid, 0 if lid in hs else 1, round(etat.charge.get(lid, 0.0) * 100, 1),
                round(etat.transit_kw.get(lid, 0.0) / 1000, 3), round(i, 1),
                round(etat.tension_kv[ext], 3) if ext in etat.tension_kv else None,
                1 if ext in etat.tension_kv else 0,
                round(etat.tension_pu[ext], 4) if ext in etat.tension_pu else None,
                1 if ext in secours else 0,
            ))
    return etats


# ---------------------------------------------------------------------------------------------
# Groupes électrogènes
# ---------------------------------------------------------------------------------------------

def generer_groupes_electrogenes(postes_htb: list[PosteHTB], rng: random.Random) -> list[dict]:
    """1 à 3 groupes électrogènes par poste HTB, positionnés à proximité."""
    groupes = []
    gid = 0
    for htb in postes_htb:
        nb = rng.randint(1, 3)
        for i in range(nb):
            gid += 1
            puissance = rng.choice(PUISSANCES_GE_KW)
            lat, lon = _deplacer(htb.lat, htb.lon, rng.uniform(0.05, 0.3), rng.uniform(0, 2 * math.pi))
            groupes.append({
                "id": f"GE-{gid:04d}",
                "poste_htb_id": htb.id,
                "nom": f"Groupe {htb.id}-{i + 1}",
                "puissance_kw": puissance,
                "type_carburant": rng.choice(TYPES_CARBURANT),
                "autonomie_h": rng.choice([8, 12, 24, 48, 72]),
                "mobile": 1 if rng.random() < 0.3 else 0,
                "etat": rng.choice(ETATS_GE),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
            })
    return groupes


# ---------------------------------------------------------------------------------------------
# Écriture
# ---------------------------------------------------------------------------------------------

def _sans_prives(lignes: list[dict]) -> list[dict]:
    return [{k: v for k, v in d.items() if not k.startswith("_")} for d in lignes]


def _inserer(cx: sqlite3.Connection, table: str, lignes: list[dict]) -> None:
    lignes = _sans_prives(lignes)
    if not lignes:
        return
    colonnes = list(lignes[0])
    cx.executemany(f"INSERT INTO {table} ({', '.join(colonnes)}) VALUES ({', '.join(':' + c for c in colonnes)})",  # noqa: S608
                   lignes)


def peupler_base(chemin_db: Path | str | None = None, postes_htb: list[PosteHTB] | None = None,
                 debut: datetime = DEBUT, jours: int = JOURS, cfg: Mapping | None = None,
                 communes: list[CommuneHTA] | None = None) -> Path:
    cfg = cfg or get_config()
    chemin_db = Path(chemin_db) if chemin_db else chemin(cfg["paths"].get("database_bt", "data/bt.db"))
    base_htb = chemin(cfg["paths"]["database"])
    postes_htb = postes_htb if postes_htb is not None else lire_postes_htb(base_htb)
    communes = communes if communes is not None else lire_communes(base_htb)
    limites = LimitesHTA.depuis_config(cfg.get("hta", {}))
    rng = random.Random(SEED)

    postes_hta = generer_postes_hta(postes_htb, rng)
    ps_dict = {p["id"]: p for p in postes_hta}
    departs, lignes, postes_distrib = generer_departs_et_lignes(postes_hta, generer_unites(communes, postes_htb, rng),
                                                                rng)
    dep_dict = {d["id"]: d for d in departs}
    dimensionner(lignes, postes_distrib, ps_dict, dep_dict)
    bouclages = generer_bouclages(lignes, dep_dict, rng)
    facteurs = [{"poste_htb_id": p.id, "semaine": s, "facteur": round(f, 4)}
                for p in postes_htb for s, f in sorted(p.facteurs.items())]
    modele = construire_modele(postes_hta, departs, lignes, bouclages, postes_distrib, facteurs)
    incidents = generer_incidents(lignes, rng, debut, jours)
    completer_incidents(modele, incidents, limites)
    etats = generer_etats(modele, lignes, incidents, limites, debut, jours)
    groupes_elec = generer_groupes_electrogenes(postes_htb, rng)

    cx = connecter(chemin_db)
    try:
        appliquer_migrations(cx, "bt")
        with cx:
            for table in ("incident_hta", "etat_ligne_hta", "bouclage_hta", "poste_distribution", "ligne_hta",
                          "depart_hta", "poste_hta", "facteur_semaine_hta", "groupe_electrogene"):
                cx.execute(f"DELETE FROM {table}")  # noqa: S608 - noms de tables internes
            _inserer(cx, "poste_hta", postes_hta)
            _inserer(cx, "depart_hta", departs)
            _inserer(cx, "ligne_hta", lignes)
            _inserer(cx, "poste_distribution", postes_distrib)
            _inserer(cx, "bouclage_hta", bouclages)
            _inserer(cx, "facteur_semaine_hta", facteurs)
            cx.executemany(
                "INSERT INTO etat_ligne_hta (ts, ligne_id, disponible, charge_pct, puissance_mw, intensite_a, "
                "tension_kv, alimentee, tension_pu, en_secours) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", etats)
            _inserer(cx, "incident_hta", incidents)
            _inserer(cx, "groupe_electrogene", groupes_elec)
    finally:
        cx.close()

    print(f"Base HTA créée : {chemin_db}")
    for nom, n in (("communes desservies", len({lg["commune_insee"] for lg in lignes})),
                   ("postes sources HTA", len(postes_hta)), ("départs", len(departs)), ("tronçons", len(lignes)),
                   ("postes de distribution", len(postes_distrib)), ("bouclages", len(bouclages)),
                   ("états horaires", len(etats)), ("incidents", len(incidents)),
                   ("groupes électrogènes", len(groupes_elec))):
        print(f"  {nom:25s} : {n:>8,}")
    return chemin_db


if __name__ == "__main__":
    peupler_base()
