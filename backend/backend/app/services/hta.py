"""Tensions du réseau HTA et conséquences de la perte d'un tronçon (calculées à la demande)."""

from __future__ import annotations

from datetime import datetime
from functools import cached_property
from typing import Any

from ...core.hta import (
    AnalysePerte,
    EtatHTA,
    LimitesHTA,
    analyser_perte,
    etat_reseau,
    statut_charge,
    statut_tension,
)
from ...data.bt_repository import BTRepository
from ..errors import ErreurApi

_GRAVITE = {"normal": 0, "vigilance": 1, "critique": 2, "coupe": 3}


def _arrondi(x: float | None, n: int = 4) -> float | None:
    return None if x is None else round(x, n)


class ServiceHTA:
    def __init__(self, repo: BTRepository, cfg: dict[str, Any]):
        self.repo = repo
        self.limites = LimitesHTA.depuis_config(cfg.get("hta", {}))

    @property
    def modele(self):
        return self.repo.modele

    @cached_property
    def _depart_de_noeud(self) -> dict[str, str]:
        reseau, dep = self.modele.reseau, self.modele.depart_de_troncon
        return {b.extremite: dep[k] for k, b in reseau.troncons.items()}

    @cached_property
    def _postes_par_noeud(self) -> dict[str, int]:
        ext = {k: b.extremite for k, b in self.modele.reseau.troncons.items()}
        compte: dict[str, int] = {}
        for p in self.repo.postes_distribution():
            compte[ext[p["ligne_id"]]] = compte.get(ext[p["ligne_id"]], 0) + 1
        return compte

    def _verifier_troncons(self, ids: list[str]) -> None:
        inconnus = [i for i in ids if i not in self.modele.reseau.troncons]
        if inconnus:
            raise ErreurApi("TRONCON_INCONNU", f"Tronçon(s) HTA inconnu(s) : {', '.join(inconnus)}", 404)

    def _depart_ou_404(self, depart_id: str) -> list[str]:
        troncons = self.modele.troncons_par_depart.get(depart_id)
        if not troncons:
            raise ErreurApi("DEPART_INCONNU", f"Départ HTA inconnu : {depart_id}", 404)
        return troncons

    # -----------------------------------------------------------------------------------------

    def _ligne_troncon(self, tid: str, etat: EtatHTA, distance: float, ordre: int) -> dict[str, Any]:
        b = self.modele.reseau.troncons[tid]
        u_pu = etat.tension_pu.get(b.extremite)
        charge = etat.charge.get(tid)
        return {
            "ordre": ordre, "troncon": tid, "noeud": b.extremite, "distance_km": round(distance, 3),
            "tension_kv": _arrondi(etat.tension_kv.get(b.extremite), 3), "tension_pu": _arrondi(u_pu),
            "statut_tension": statut_tension(u_pu, self.limites),
            "intensite_a": _arrondi(etat.intensite_a.get(tid), 1), "intensite_max_a": b.i_max_a,
            "charge_pct": _arrondi(charge * 100 if charge is not None else None, 1),
            "statut_charge": statut_charge(charge, self.limites),
            "transit_mw": _arrondi(etat.transit_kw[tid] / 1000 if tid in etat.transit_kw else None, 3),
        }

    def profil_depart(self, depart_id: str, instant: datetime, hors_service: list[str] | None = None) -> dict[str, Any]:
        """Tension et charge de chaque tronçon d'un départ, du poste source jusqu'au bout."""
        troncons = self._depart_ou_404(depart_id)
        hs = hors_service or []
        self._verifier_troncons(hs)
        etat = etat_reseau(self.modele.reseau, self.modele.charges(instant), hs, self.limites)
        distance, lignes = 0.0, []
        for ordre, tid in enumerate(troncons, start=1):
            distance += self.modele.reseau.troncons[tid].longueur_km
            lignes.append(self._ligne_troncon(tid, etat, distance, ordre))
        source = self.modele.reseau.troncons[troncons[0]].origine
        valeurs = [lg["tension_pu"] for lg in lignes if lg["tension_pu"] is not None]
        pire = max((lg["statut_tension"] for lg in lignes), key=_GRAVITE.get, default="normal")
        return {
            "depart_id": depart_id, "datetime": instant.isoformat(timespec="minutes"), "poste_source": source,
            "u_nom_kv": self.modele.reseau.u_nom(source),
            "consigne_pu": self.modele.reseau.sources[source].consigne_pu,
            "hors_service": hs, "bouclages_fermes": etat.bouclages_fermes,
            "u_min_pu": min(valeurs) if valeurs else None, "statut": pire, "troncons": lignes,
        }

    # -----------------------------------------------------------------------------------------

    def _departs_touches(self, a: AnalysePerte) -> set[str]:
        """Départ du tronçon perdu et départs reliés par les bouclages fermés."""
        departs = {self.modele.depart_de_troncon[a.troncon]}
        for bc in a.apres.bouclages_fermes:
            b = self.modele.reseau.bouclages[bc]
            departs |= {self._depart_de_noeud.get(b.origine), self._depart_de_noeud.get(b.extremite)} - {None}
        return departs

    def _resume(self, a: AnalysePerte, charges: dict[str, float]) -> dict[str, Any]:
        reseau = self.modele.reseau
        departs = self._departs_touches(a)
        noeuds = [n for n, d in self._depart_de_noeud.items() if d in departs]
        branches = [*(t for t, d in self.modele.depart_de_troncon.items() if d in departs), *a.apres.bouclages_fermes]
        charge_max = max((a.apres.charge[k] for k in branches if k in a.apres.charge), default=None)
        clients = a.clients(reseau, a.noeuds_coupes_sans_reprise)
        repris = a.clients(reseau, a.noeuds_realimentes)
        coupes = a.clients(reseau, a.noeuds_coupes)
        return {
            "statut": a.statut(self.limites, noeuds, branches),
            "coupure": {
                "noeuds": len(a.noeuds_coupes_sans_reprise),
                "postes_distribution": sum(self._postes_par_noeud.get(n, 0) for n in a.noeuds_coupes_sans_reprise),
                "clients": clients,
                "puissance_mw": round(a.puissance_kw(charges, a.noeuds_coupes_sans_reprise) / 1000, 3),
            },
            "reprise": {
                "bouclages": a.apres.bouclages_fermes,
                "clients_realimentes": repris,
                "clients_toujours_coupes": coupes,
                "puissance_non_distribuee_mw": round(a.puissance_kw(charges, a.noeuds_coupes) / 1000, 3),
                "partielle": bool(a.noeuds_realimentes) and bool(a.noeuds_coupes),
            },
            "departs_touches": sorted(departs),
            "u_min_apres_pu": _arrondi(a.apres.u_min_pu(noeuds)),
            "charge_max_apres_pct": _arrondi(charge_max * 100 if charge_max is not None else None, 1),
        }

    def _message(self, tid: str, r: dict[str, Any]) -> str:
        c, rep = r["coupure"], r["reprise"]
        if not c["clients"]:
            return f"La perte de {tid} ne coupe aucun client."
        texte = (f"La perte de {tid} coupe {c['clients']} clients ({c['postes_distribution']} postes HTA/BT, "
                 f"{c['puissance_mw']:.2f} MW).")
        if not rep["bouclages"]:
            return texte + " Aucun bouclage ne permet de les réalimenter."
        texte += f" Fermeture de {', '.join(rep['bouclages'])} : {rep['clients_realimentes']} clients réalimentés"
        if rep["clients_toujours_coupes"]:
            texte += f", {rep['clients_toujours_coupes']} restent coupés (limites de tension ou de courant)"
        return texte + f" ; tension minimale après reprise {r['u_min_apres_pu']:.3f} p.u."

    def contingence(self, ligne_id: str, instant: datetime,
                    deja_hors_service: list[str] | None = None) -> dict[str, Any]:
        """Avant / après la perte d'un tronçon, avec la reprise par bouclage."""
        hs = deja_hors_service or []
        self._verifier_troncons([ligne_id, *hs])
        reseau = self.modele.reseau
        charges = self.modele.charges(instant)
        a = analyser_perte(reseau, charges, ligne_id, self.limites, hs)
        resume = self._resume(a, charges)

        departs = set(resume["departs_touches"])
        noeuds = []
        for n, dep in sorted(self._depart_de_noeud.items()):
            if dep not in departs:
                continue
            u0, u1 = a.avant.tension_pu.get(n), a.apres.tension_pu.get(n)
            noeuds.append({
                "noeud": n, "depart_id": dep, "clients": reseau.clients.get(n, 0),
                "avant_pu": _arrondi(u0), "apres_pu": _arrondi(u1),
                "avant_kv": _arrondi(a.avant.tension_kv.get(n), 3), "apres_kv": _arrondi(a.apres.tension_kv.get(n), 3),
                "statut_avant": statut_tension(u0, self.limites), "statut_apres": statut_tension(u1, self.limites),
                "realimente": n in a.noeuds_realimentes,
            })
        courants = []
        branches = [*(t for t, d in self.modele.depart_de_troncon.items() if d in departs), *a.apres.bouclages_fermes]
        for k in sorted(set(branches)):
            c0, c1 = a.avant.charge.get(k), a.apres.charge.get(k)
            courants.append({
                "branche": k, "type": "bouclage" if k in reseau.bouclages else "troncon",
                "avant_pct": _arrondi(c0 * 100 if c0 is not None else None, 1),
                "apres_pct": _arrondi(c1 * 100 if c1 is not None else None, 1),
                "statut_apres": "hors_service" if k == ligne_id else statut_charge(c1, self.limites),
            })
        return {
            "ligne_id": ligne_id, "depart_id": self.modele.depart_de_troncon[ligne_id],
            "datetime": instant.isoformat(timespec="minutes"), "deja_hors_service": hs,
            **resume, "message": self._message(ligne_id, resume), "noeuds": noeuds, "courants": courants,
        }

    def n1(self, instant: datetime, depart_id: str | None = None, poste_hta_id: str | None = None) -> dict[str, Any]:
        """Perte de chaque tronçon d'un départ (ou d'un poste source), du plus grave au moins grave."""
        if depart_id:
            troncons = self._depart_ou_404(depart_id)
        elif poste_hta_id:
            if poste_hta_id not in self.modele.reseau.sources:
                raise ErreurApi("POSTE_HTA_INCONNU", f"Poste source HTA inconnu : {poste_hta_id}", 404)
            deps = [d["id"] for d in self.repo.departs(poste_hta_id)]
            troncons = [t for d in deps for t in self.modele.troncons_par_depart.get(d, [])]
        else:
            raise ErreurApi("PARAMETRE_MANQUANT", "Préciser depart_id ou poste_hta_id", 422)
        charges = self.modele.charges(instant)
        resultats = []
        for tid in troncons:
            a = analyser_perte(self.modele.reseau, charges, tid, self.limites)
            r = self._resume(a, charges)
            resultats.append({"ligne_id": tid, "depart_id": self.modele.depart_de_troncon[tid], "statut": r["statut"],
                              "clients_coupes": r["coupure"]["clients"],
                              "clients_realimentes": r["reprise"]["clients_realimentes"],
                              "clients_toujours_coupes": r["reprise"]["clients_toujours_coupes"],
                              "bouclages": r["reprise"]["bouclages"], "u_min_apres_pu": r["u_min_apres_pu"],
                              "charge_max_apres_pct": r["charge_max_apres_pct"]})
        resultats.sort(key=lambda x: (-_GRAVITE[x["statut"]], -x["clients_toujours_coupes"],
                                      x["u_min_apres_pu"] if x["u_min_apres_pu"] is not None else 9, x["ligne_id"]))
        return {"datetime": instant.isoformat(timespec="minutes"), "depart_id": depart_id,
                "poste_hta_id": poste_hta_id, "pertes": resultats}
