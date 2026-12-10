"""Requêtes sur la base HTA (moyenne tension, 20 kV). Toutes paramétrées."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Iterable, Mapping
from datetime import datetime
from functools import cached_property
from typing import Any

from ..core.hta import Branche, ModeleHTA, ReseauHTA, Source


def construire_modele(postes_hta: Iterable[Mapping], departs: Iterable[Mapping], lignes: Iterable[Mapping],
                      bouclages: Iterable[Mapping], postes_distribution: Iterable[Mapping],
                      facteurs: Iterable[Mapping] = ()) -> ModeleHTA:
    """Modèle de calcul à partir des lignes des tables (ou des dictionnaires du générateur)."""
    postes_hta, departs, lignes = list(postes_hta), list(departs), list(lignes)
    htb_de_poste = {p["id"]: p["poste_htb_id"] for p in postes_hta}
    htb_de_depart = {d["id"]: htb_de_poste[d["poste_hta_id"]] for d in departs}
    troncons = {lg["id"]: Branche(lg["id"], lg["origine"], lg["extremite"], lg["resistance_ohm"],
                                  lg["reactance_ohm"], lg["intensite_max_a"], lg["longueur_km"]) for lg in lignes}
    noeud_de_ligne = {lg["id"]: lg["extremite"] for lg in lignes}
    charges: dict[str, float] = {}
    clients: dict[str, int] = {}
    for p in postes_distribution:
        n = noeud_de_ligne[p["ligne_id"]]
        charges[n] = charges.get(n, 0.0) + float(p["pointe_kw"] or 0.0)
        clients[n] = clients.get(n, 0) + int(p["nb_clients_bt"] or 0)
    par_depart: dict[str, list[Mapping]] = {}
    for lg in lignes:
        par_depart.setdefault(lg["depart_id"], []).append(lg)
    fact: dict[str, dict[int, float]] = {}
    for f in facteurs:
        fact.setdefault(f["poste_htb_id"], {})[int(f["semaine"])] = float(f["facteur"])
    reseau = ReseauHTA(
        sources={p["id"]: Source(p["id"], float(p["tension_kv"]), float(p.get("consigne_pu") or 1.03))
                 for p in postes_hta},
        troncons=troncons,
        bouclages={b["id"]: Branche(b["id"], b["noeud_a"], b["noeud_b"], b["resistance_ohm"], b["reactance_ohm"],
                                    b["intensite_max_a"], b["longueur_km"]) for b in bouclages},
        charges_pointe_kw=charges, clients=clients,
    )
    return ModeleHTA(
        reseau=reseau,
        poste_htb_de_noeud={lg["extremite"]: htb_de_depart[lg["depart_id"]] for lg in lignes},
        facteurs_semaine=fact,
        depart_de_troncon={lg["id"]: lg["depart_id"] for lg in lignes},
        troncons_par_depart={d: [lg["id"] for lg in sorted(ls, key=lambda x: x["ordre"])]
                             for d, ls in par_depart.items()},
    )


class BTRepository:

    def __init__(self, connexion: sqlite3.Connection | Callable[[], sqlite3.Connection]):
        self._connexion = connexion

    @cached_property
    def cx(self) -> sqlite3.Connection:
        if isinstance(self._connexion, sqlite3.Connection):
            return self._connexion
        return self._connexion()

    def _rows(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        return [dict(r) for r in self.cx.execute(sql, params)]

    @cached_property
    def modele(self) -> ModeleHTA:
        """Modèle de calcul des tensions (chargé une fois ; la base est en lecture seule)."""
        return construire_modele(self._rows("SELECT * FROM poste_hta"), self._rows("SELECT * FROM depart_hta"),
                                 self._rows("SELECT * FROM ligne_hta"), self._rows("SELECT * FROM bouclage_hta"),
                                 self._rows("SELECT ligne_id, pointe_kw, nb_clients_bt FROM poste_distribution"),
                                 self._rows("SELECT * FROM facteur_semaine_hta"))

    def geometrie(self) -> dict[str, dict[str, Any]]:
        """Tronçons avec leurs deux extrémités (lat, lon), leur longueur et leur pose (aérien ou non)."""
        position = {p["id"]: (p["lat"], p["lon"]) for p in self._rows("SELECT id, lat, lon FROM poste_hta")}
        lignes = self._rows("SELECT id, depart_id, origine, extremite, longueur_km, aerien, commune_insee, "
                            "commune_nom, extremite_lat, extremite_lon FROM ligne_hta ORDER BY depart_id, ordre")
        for lg in lignes:
            if lg["extremite_lat"] is not None:
                position[lg["extremite"]] = (lg["extremite_lat"], lg["extremite_lon"])
        return {lg["id"]: {**lg, "a": position.get(lg["origine"]), "b": position.get(lg["extremite"])}
                for lg in lignes}

    def geometrie_geojson(self) -> dict:
        """GeoJSON FeatureCollection des tronçons HTA avec coordonnées des extrémités."""
        geo = self.geometrie()
        features = []
        for lid, lg in geo.items():
            a = lg.get("a")
            b = lg.get("b")
            if not a or not b or None in a or None in b:
                continue
            features.append({
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": [[a[1], a[0]], [b[1], b[0]]]},
                "properties": {
                    "id": lid,
                    "depart_id": lg.get("depart_id"),
                    "aerien": lg.get("aerien", 1),
                    "longueur_km": lg.get("longueur_km"),
                    "commune_nom": lg.get("commune_nom"),
                },
            })
        return {"type": "FeatureCollection", "features": features}

    def clients_par_poste_htb(self) -> dict[str, int]:
        """Clients BT desservis sous chaque poste HTB (coupés si le poste HTB n'est plus alimenté)."""
        return {r["poste_htb_id"]: int(r["clients"] or 0) for r in self._rows(
            "SELECT ph.poste_htb_id, SUM(pd.nb_clients_bt) AS clients FROM poste_distribution pd "
            "JOIN ligne_hta l ON l.id = pd.ligne_id JOIN depart_hta d ON d.id = l.depart_id "
            "JOIN poste_hta ph ON ph.id = d.poste_hta_id GROUP BY ph.poste_htb_id")}

    def ligne(self, ligne_id: str) -> dict[str, Any] | None:
        lignes = self._rows("SELECT * FROM ligne_hta WHERE id = ?", (ligne_id,))
        return lignes[0] if lignes else None

    def depart(self, depart_id: str) -> dict[str, Any] | None:
        lignes = self._rows("SELECT * FROM depart_hta WHERE id = ?", (depart_id,))
        return lignes[0] if lignes else None

    def bouclages(self, depart_id: str | None = None) -> list[dict[str, Any]]:
        if depart_id:
            return self._rows("SELECT * FROM bouclage_hta WHERE depart_a = ? OR depart_b = ? ORDER BY id",
                              (depart_id, depart_id))
        return self._rows("SELECT * FROM bouclage_hta ORDER BY id")

    def stats(self) -> dict[str, int]:
        return {
            "postes_hta": self.cx.execute("SELECT COUNT(*) FROM poste_hta").fetchone()[0],
            "departs": self.cx.execute("SELECT COUNT(*) FROM depart_hta").fetchone()[0],
            "lignes": self.cx.execute("SELECT COUNT(*) FROM ligne_hta").fetchone()[0],
            "postes_distribution": self.cx.execute("SELECT COUNT(*) FROM poste_distribution").fetchone()[0],
            "incidents": self.cx.execute("SELECT COUNT(*) FROM incident_hta").fetchone()[0],
            "bouclages": self.cx.execute("SELECT COUNT(*) FROM bouclage_hta").fetchone()[0],
            "groupes_electrogenes": self.cx.execute("SELECT COUNT(*) FROM groupe_electrogene").fetchone()[0],
        }

    def postes_hta(self, poste_htb: str | None = None) -> list[dict[str, Any]]:
        if poste_htb:
            return self._rows("SELECT * FROM poste_hta WHERE poste_htb_id = ? ORDER BY id", (poste_htb,))
        return self._rows("SELECT * FROM poste_hta ORDER BY id")

    def creer_poste_hta(self, data: dict[str, Any]) -> dict[str, Any]:
        cols = list(data.keys())
        self.cx.execute(
            f"INSERT INTO poste_hta ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})", data)
        self.cx.commit()
        return data

    def supprimer_poste_hta(self, poste_id: str) -> bool:
        cur = self.cx.execute("DELETE FROM poste_hta WHERE id = ?", (poste_id,))
        self.cx.commit()
        return cur.rowcount > 0

    def departs(self, poste_hta_id: str | None = None) -> list[dict[str, Any]]:
        if poste_hta_id:
            return self._rows("SELECT * FROM depart_hta WHERE poste_hta_id = ? ORDER BY id", (poste_hta_id,))
        return self._rows("SELECT * FROM depart_hta ORDER BY id")

    def lignes(self, depart_id: str | None = None, commune_insee: str | None = None) -> list[dict[str, Any]]:
        if commune_insee:
            return self._rows("SELECT * FROM ligne_hta WHERE commune_insee = ? ORDER BY depart_id, ordre",
                              (commune_insee.upper(),))
        if depart_id:
            return self._rows("SELECT * FROM ligne_hta WHERE depart_id = ? ORDER BY ordre", (depart_id,))
        return self._rows("SELECT * FROM ligne_hta ORDER BY id")

    def creer_ligne_hta(self, data: dict[str, Any]) -> dict[str, Any]:
        cols = list(data.keys())
        self.cx.execute(
            f"INSERT INTO ligne_hta ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})", data)
        self.cx.commit()
        return data

    def supprimer_ligne_hta(self, ligne_id: str) -> bool:
        cur = self.cx.execute("DELETE FROM ligne_hta WHERE id = ?", (ligne_id,))
        self.cx.commit()
        return cur.rowcount > 0

    def postes_distribution(self, ligne_id: str | None = None) -> list[dict[str, Any]]:
        if ligne_id:
            return self._rows("SELECT * FROM poste_distribution WHERE ligne_id = ? ORDER BY id", (ligne_id,))
        return self._rows("SELECT * FROM poste_distribution ORDER BY id")

    def etat_a(self, date: datetime) -> list[dict[str, Any]]:
        ts = date.strftime("%Y-%m-%dT%H:%M")
        return self._rows("SELECT * FROM etat_ligne_hta WHERE ts = ?", (ts,))

    def incidents(self, debut: datetime | None = None, fin: datetime | None = None) -> list[dict[str, Any]]:
        d = debut.strftime("%Y-%m-%dT%H:%M") if debut else "0000"
        f = fin.strftime("%Y-%m-%dT%H:%M") if fin else "9999"
        return self._rows(
            "SELECT * FROM incident_hta WHERE (fin IS NULL OR fin >= ?) AND debut <= ? ORDER BY debut",
            (d, f),
        )

    def incidents_par_cause(self) -> list[dict[str, Any]]:
        return self._rows(
            "SELECT cause, COUNT(*) AS nb, SUM(clients_coupes) AS total_clients_coupes, "
            "ROUND(AVG(duree_min), 1) AS duree_moyenne_min "
            "FROM incident_hta GROUP BY cause ORDER BY nb DESC"
        )

    # -- Groupes électrogènes ------------------------------------------------

    def groupes_electrogenes(self, poste_htb: str | None = None) -> list[dict[str, Any]]:
        if poste_htb:
            return self._rows("SELECT * FROM groupe_electrogene WHERE poste_htb_id = ? ORDER BY id", (poste_htb,))
        return self._rows("SELECT * FROM groupe_electrogene ORDER BY id")

    def groupe_electrogene(self, ge_id: str) -> dict[str, Any] | None:
        rows = self._rows("SELECT * FROM groupe_electrogene WHERE id = ?", (ge_id,))
        return rows[0] if rows else None

    def creer_groupe_electrogene(self, data: dict[str, Any]) -> dict[str, Any]:
        cols = list(data.keys())
        self.cx.execute(
            f"INSERT INTO groupe_electrogene ({', '.join(cols)}) VALUES ({', '.join(':' + c for c in cols)})",
            data)
        self.cx.commit()
        return data

    def modifier_groupe_electrogene(self, ge_id: str, data: dict[str, Any]) -> dict[str, Any] | None:
        existing = self.groupe_electrogene(ge_id)
        if not existing:
            return None
        sets = ", ".join(f"{k} = :{k}" for k in data)
        self.cx.execute(f"UPDATE groupe_electrogene SET {sets} WHERE id = :_id", {**data, "_id": ge_id})
        self.cx.commit()
        return {**existing, **data}

    def supprimer_groupe_electrogene(self, ge_id: str) -> bool:
        cur = self.cx.execute("DELETE FROM groupe_electrogene WHERE id = ?", (ge_id,))
        self.cx.commit()
        return cur.rowcount > 0

    # -- Lignes critiques ----------------------------------------------------

    def lignes_critiques(self, seuil_charge_pct: float = 80) -> list[dict[str, Any]]:
        return self._rows(
            "SELECT ligne_id, ROUND(AVG(charge_pct), 1) AS charge_moy, "
            "ROUND(MAX(charge_pct), 1) AS charge_max, COUNT(*) AS nb_heures_sur_seuil "
            "FROM etat_ligne_hta WHERE charge_pct >= ? "
            "GROUP BY ligne_id ORDER BY charge_max DESC",
            (seuil_charge_pct,),
        )
