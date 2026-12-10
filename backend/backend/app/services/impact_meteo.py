"""Impact des vents violents et des orages sur les réseaux HTB et HTA, à un instant donné.

Pour chaque ouvrage (ligne ou poste HTB, tronçon HTA aérien), on croise sa géométrie avec la grille
météo heure par heure : rafales le long de l'ouvrage, présence d'un orage, et probabilité de
déclenchement (``core/meteo_risque.py``). On en déduit les conséquences de sa perte :

* HTB : flux DC sur le réseau complet (postes coupés, surcharges), puis clients HTA desservis par les
  postes HTB coupés ;
* HTA : coupure de l'aval du tronçon et reprise par bouclage (``core/hta.py``).

Le **risque** d'un ouvrage est sa probabilité de déclenchement × le nombre de clients que sa perte
laisserait sans courant.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import cached_property
from typing import Any

from ...core.hta import analyser_perte
from ...core.meteo import GrilleMeteo, Point, distance_km, masque_orage, points_ligne, suivre_cellules
from ...core.meteo_impact import consequences_perte
from ...core.meteo_risque import ExpositionOuvrage, Fragilite, exposer
from ..errors import ErreurApi
from .hta import ServiceHTA
from .meteo import LIBELLES, ServiceMeteo


@dataclass(frozen=True)
class Ouvrage:
    reseau: str              # "htb" | "hta"
    type: str                # "ligne" | "poste" | "troncon"
    id: str
    points: tuple[Point, ...]
    longueur_km: float
    fragilite: str           # clé de ServiceImpactMeteo.fragilites
    libelle: str
    depart_id: str | None = None


def _r(x: float, n: int = 3) -> float:
    return round(float(x), n)


class ServiceImpactMeteo:
    def __init__(self, meteo: ServiceMeteo, hta: ServiceHTA | None, cfg: dict[str, Any]):
        self.meteo = meteo
        self.hta = hta
        f = cfg["meteo"]["fragilite"]
        grele = float(f.get("facteur_grele", 2.0))
        self.fragilites = {k: Fragilite.depuis_config(f[k], grele) for k in ("htb_ligne", "htb_poste", "hta_aerien")}
        self.p_min = float(f.get("probabilite_min", 0.01))
        self.pas_km = float(cfg["meteo"].get("pas_echantillonnage_ligne_km", 2.0))

    # --- Géométrie des ouvrages -----------------------------------------------------------

    @cached_property
    def ouvrages(self) -> list[Ouvrage]:
        postes, lignes = self.meteo._geometrie_reseau()
        out = [Ouvrage("htb", "poste", pid, (p,), 0.0, "htb_poste", pid) for pid, p in sorted(postes.items())]
        for lid, (a, b) in sorted(lignes.items()):
            out.append(Ouvrage("htb", "ligne", lid, tuple(points_ligne(a, b, self.pas_km)), distance_km(a, b),
                               "htb_ligne", lid))
        if self.hta is not None:
            for tid, t in self.hta.repo.geometrie().items():
                if not t["aerien"] or t["a"] is None or t["b"] is None:
                    continue  # souterrain : insensible au vent et à la foudre
                out.append(Ouvrage("hta", "troncon", tid, tuple(points_ligne(t["a"], t["b"], self.pas_km)),
                                   float(t["longueur_km"]), "hta_aerien", t["commune_nom"] or tid, t["depart_id"]))
        return out

    @cached_property
    def _clients_par_poste_htb(self) -> dict[str, int]:
        return self.hta.repo.clients_par_poste_htb() if self.hta is not None else {}

    def _expositions(self, g: GrilleMeteo, reseaux: set[str]) -> list[tuple[Ouvrage, ExpositionOuvrage]]:
        orage, grele = masque_orage(g, self.meteo.seuils)
        return [(o, exposer(g, orage, grele, o.points, o.longueur_km, self.fragilites[o.fragilite]))
                for o in self.ouvrages if o.reseau in reseaux]

    # --- Conséquences ---------------------------------------------------------------------

    def _consequences(self, o: Ouvrage, instant: datetime) -> dict[str, Any]:
        if o.reseau == "htb":
            return self._consequences_htb(o, instant)
        modele = self.hta.modele
        a = analyser_perte(modele.reseau, modele.charges(instant), o.id, self.hta.limites)
        return {
            "clients_coupes": a.clients(modele.reseau, a.noeuds_coupes_sans_reprise),
            "clients_realimentes": a.clients(modele.reseau, a.noeuds_realimentes),
            "clients_sans_courant": a.clients(modele.reseau, a.noeuds_coupes),
            "bouclages": a.apres.bouclages_fermes,
        }

    def _consequences_htb(self, o: Ouvrage, instant: datetime) -> dict[str, Any]:
        s = self.meteo.surcharges
        perte = {o.id} if o.type == "ligne" else set(self.meteo.reseau.repo.reseau.lignes_du_poste(o.id))
        propre = frozenset({o.id}) if o.type == "poste" else frozenset()
        c = consequences_perte(s.postes, s.lignes, set(), perte, s.charges(instant, set()), s.sources,
                               s.reglages["thresholds"], propre)
        coupes = [*c.postes_coupes, *propre]
        clients = sum(self._clients_par_poste_htb.get(p, 0) for p in coupes)
        return {
            "gravite": c.gravite, "postes_htb_coupes": coupes, "charge_coupee_mw": _r(c.charge_coupee_mw, 1),
            "surcharges": [x.ligne_id for x in c.surcharges],
            "clients_coupes": clients, "clients_realimentes": 0, "clients_sans_courant": clients,
        }

    # --- Instant --------------------------------------------------------------------------

    def _indice(self, g: GrilleMeteo, instant: datetime | None, dans_h: float | None) -> int:
        if instant is None:
            instant = self.meteo.maintenant() + timedelta(hours=dans_h or 0)
        instant = instant.replace(minute=0, second=0, microsecond=0, tzinfo=None)
        if instant not in g.instants:
            raise ErreurApi("INSTANT_HORS_PREVISION",
                            f"Aucune donnée météo à {instant:%d/%m/%Y %Hh} : prévision du {g.instants[0]:%d/%m %Hh} "
                            f"au {g.instants[-1]:%d/%m %Hh}",
                            details={"debut": g.instants[0].isoformat(), "fin": g.instants[-1].isoformat()})
        return g.instants.index(instant)

    @staticmethod
    def _reseaux(reseau: str) -> set[str]:
        if reseau not in ("htb", "hta", "tous"):
            raise ErreurApi("RESEAU_INCONNU", f"réseau inconnu : {reseau} (attendu : htb, hta, tous)")
        return {"htb", "hta"} if reseau == "tous" else {reseau}

    def _message(self, o: Ouvrage, phenomene: str | None, e: ExpositionOuvrage, t: int, p: float,
                 c: dict[str, Any]) -> str:
        nature = {"ligne": "la ligne", "poste": "le poste", "troncon": "le tronçon HTA"}[o.type]
        cause = LIBELLES.get(phenomene or "", "Rafales")
        texte = (f"{cause} sur {nature} {o.id}"
                 + (f" ({o.libelle})" if o.libelle != o.id else "")
                 + f" : rafales {e.rafale_max_kmh[t]:.0f} km/h"
                 + (", grêle" if e.grele[t] else "") + f", déclenchement probable à {p:.0%} dans l'heure.")
        if c["clients_sans_courant"]:
            texte += f" Sa perte laisserait {c['clients_sans_courant']} clients sans courant"
            if c["clients_realimentes"]:
                texte += f" ({c['clients_realimentes']} autres réalimentés par bouclage)"
            texte += "."
        elif c["clients_coupes"]:
            texte += f" Sa perte couperait {c['clients_coupes']} clients, tous réalimentables par bouclage."
        else:
            texte += " Sa perte ne couperait aucun client."
        return texte

    def instantane(self, source: str, instant: datetime | None = None, dans_h: float | None = None,
                   reseau: str = "tous") -> dict[str, Any]:
        """Ouvrages exposés à l'heure choisie, du plus risqué au moins risqué, et cellules présentes."""
        g = self.meteo.grille(source)
        t = self._indice(g, instant, dans_h)
        reseaux = self._reseaux(reseau)
        seuil_vent = self.meteo.seuils.rafale_vigilance_kmh
        ouvrages = []
        for o, e in self._expositions(g, reseaux):
            p = float(e.probabilite[t])
            phenomene = e.phenomene(t, seuil_vent)
            if p < self.p_min and phenomene is None:
                continue
            c = self._consequences(o, g.instants[t])
            ouvrages.append({
                "reseau": o.reseau, "type": o.type, "id": o.id, "libelle": o.libelle, "depart_id": o.depart_id,
                "phenomene": phenomene, "rafale_kmh": _r(e.rafale_max_kmh[t], 1), "orage": bool(e.orage[t]),
                "grele": bool(e.grele[t]),
                "point_max": [_r(e.point_max[t][0], 4), _r(e.point_max[t][1], 4)],
                "probabilite_heure": _r(p, 4),
                "probabilite_episode": _r(e.probabilite_cumulee(t), 4),
                "consequences": c, "risque_clients": _r(p * c["clients_sans_courant"], 1),
                "message": self._message(o, phenomene, e, t, p, c),
            })
        ouvrages.sort(key=lambda x: (-x["risque_clients"], -x["probabilite_heure"], x["id"]))
        cellules = [{"id": tr.id, "phenomene": tr.phenomene, "lat": _r(pt["lat"], 4), "lon": _r(pt["lon"], 4),
                     "rafale_max_kmh": pt["rafale_max_kmh"], "nb_mailles": pt["nb_mailles"]}
                    for tr in suivre_cellules(g, self.meteo.seuils,
                                              float(self.meteo.cfg_meteo["suivi_cellules"]["distance_max_km"]))
                    for pt in tr.points if pt["instant"] == g.instants[t]]
        return {
            "source": g.source, "modele": g.modele, "instant": g.instants[t].isoformat(),
            "reseaux": sorted(reseaux), "hta_disponible": self.hta is not None,
            "cellules": cellules,
            "totaux": self._totaux(ouvrages),
            "ouvrages": ouvrages,
        }

    @staticmethod
    def _totaux(ouvrages: Iterable[dict[str, Any]]) -> dict[str, Any]:
        ouvrages = list(ouvrages)
        return {
            "ouvrages_exposes": len(ouvrages),
            "declenchements_attendus": _r(sum(o["probabilite_heure"] for o in ouvrages), 2),
            "clients_sans_courant_attendus": round(sum(o["risque_clients"] for o in ouvrages)),
            "par_phenomene": {ph: sum(o["phenomene"] == ph for o in ouvrages) for ph in ("vent_violent", "orage")},
        }

    def chronologie(self, source: str, reseau: str = "tous") -> dict[str, Any]:
        """Heure par heure : ouvrages exposés, déclenchements et clients sans courant attendus.

        Pour rester rapide, les conséquences d'un ouvrage sont calculées une fois, à sa première heure
        d'exposition, puis réutilisées pour les heures suivantes.
        """
        g = self.meteo.grille(source)
        reseaux = self._reseaux(reseau)
        seuil_vent = self.meteo.seuils.rafale_vigilance_kmh
        expo = self._expositions(g, reseaux)
        clients: dict[str, int] = {}
        heures = []
        for t, instant in enumerate(g.instants):
            n, attendus, risque, phen = 0, 0.0, 0.0, {"vent_violent": 0, "orage": 0}
            pire: tuple[float, str] | None = None
            for o, e in expo:
                p = float(e.probabilite[t])
                ph = e.phenomene(t, seuil_vent)
                if p < self.p_min and ph is None:
                    continue
                if o.id not in clients:
                    clients[o.id] = self._consequences(o, instant)["clients_sans_courant"]
                n += 1
                attendus += p
                risque += p * clients[o.id]
                if ph:
                    phen[ph] += 1
                if pire is None or p * clients[o.id] > pire[0]:
                    pire = (p * clients[o.id], o.id)
            heures.append({"instant": instant.isoformat(), "ouvrages_exposes": n, "par_phenomene": phen,
                           "declenchements_attendus": _r(attendus, 2), "clients_sans_courant_attendus": round(risque),
                           "ouvrage_le_plus_risque": pire[1] if pire and pire[0] > 0 else None})
        return {"source": g.source, "modele": g.modele, "reseaux": sorted(reseaux), "heures": heures}
