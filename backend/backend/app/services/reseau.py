"""Orchestration : repository -> core -> dictionnaires prêts pour le JSON."""

from __future__ import annotations

from datetime import datetime, timedelta
from functools import cached_property
from typing import Any

from ...core.alerts import construire_alertes
from ...core.compare import comparer
from ...core.models import Alerte, AnalyseN1, Element, EtatReseau, en_dict
from ...core.n1 import analyse_n1
from ...core.state import etat_reseau
from ...data.repository import Repository
from ..errors import ErreurApi


class ServiceReseau:
    def __init__(self, repo: Repository, cfg: dict[str, Any]):
        self.repo = repo
        self.cfg = cfg

    @cached_property
    def secours(self):
        return self.repo.donnees_secours(self.cfg["secours"]["seasons"])

    @cached_property
    def mapping(self) -> dict[int, str]:
        return {int(k): v for k, v in self.cfg["states"]["mapping"].items()}

    @property
    def sans_evenement(self) -> str:
        """État d'une indisponibilité de la série qu'aucun événement ne couvre (H4)."""
        return self.cfg["states"].get("serie_sans_evenement", "indisponible")

    # --- Dates ---------------------------------------------------------------
    def source_pour(self, date: datetime) -> str:
        """histo / prev selon l'année (H14). Toute autre date est refusée.

        Une série peut couvrir plusieurs années (``histo: [2025, 2026]``, 2026 étant fictive).
        """
        for source, annees in self.cfg["timeline"]["sources"].items():
            if date.year in (annees if isinstance(annees, list) else [annees]):
                return source
        raise ErreurApi("DATE_HORS_PLAGE", f"Aucune donnée pour {date:%Y-%m-%d}",
                        details={"plages": self.repo.plages()})

    @staticmethod
    def arrondir(date: datetime) -> datetime:
        return date.replace(minute=0, second=0, microsecond=0, tzinfo=None)

    # --- Référentiel ------------------------------------------------------------
    def config_ui(self) -> dict[str, Any]:
        seuils = {f"chemins_{k}": v for k, v in self.cfg["alerts"]["chemins"].items()}
        return {
            "states": self.cfg["states"]["ui"],
            "poste_status": self.cfg["postes"]["status_ui"],
            "secours_status": self.cfg["secours"]["status_ui"],
            "alert_levels": self.cfg["alerts"]["ui"],
            "thresholds": {**seuils, **(self.cfg.get("thresholds") or {})},
            "meteo": {"phenomenes": (self.cfg.get("meteo") or {}).get("ui", {}),
                      "seuils": (self.cfg.get("meteo") or {}).get("seuils", {})},
        }

    def network_geojson(self) -> dict[str, Any]:
        reseau = self.repo.reseau
        avec_conso = self.repo.postes_avec_conso()
        features = []
        # Un ouvrage sans coordonnées (alias non déclaré, H2) n'est pas envoyé : il est inaffichable
        for p in reseau.postes.values():
            if p.lat is None or p.lon is None:
                continue
            proprietes = {"kind": "poste", "id": p.id, "is_source": p.is_source, "coord_approx": p.coord_approx,
                          "has_conso": p.id in avec_conso}
            features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [p.lon, p.lat]},
                             "properties": proprietes})
        index_circuit = {"A": 1, "B": -1}
        for lg in reseau.lignes.values():
            a, b = reseau.postes[lg.poste_a], reseau.postes[lg.poste_b]
            if None in (a.lat, a.lon, b.lat, b.lon):
                continue
            geom = {"type": "LineString", "coordinates": [[a.lon, a.lat], [b.lon, b.lat]]}
            features.append({"type": "Feature", "geometry": geom, "properties": {
                "kind": "ligne", "id": lg.id, "poste_a": lg.poste_a, "poste_b": lg.poste_b, "circuit": lg.circuit,
                "liaison": lg.liaison, "tension_kv": lg.tension_kv, "offset_index": index_circuit.get(lg.circuit, 0)}})
        return {"type": "FeatureCollection", "features": features}

    # --- État et analyse ---------------------------------------------------------
    def verifier_elements(self, elements: list[Element]) -> None:
        reseau = self.repo.reseau
        for e in elements:
            connus = reseau.lignes if e.type.value in ("ligne", "disjoncteur_ligne") else reseau.postes
            if e.id not in connus:
                raise ErreurApi("ELEMENT_INCONNU", f"{e.type.value} inconnu : {e.id}", 404, {"element": e.to_dict()})

    def etat(self, date: datetime, fictifs: list[Element] = ()) -> tuple[EtatReseau, list[Element]]:
        date = self.arrondir(date)
        source = self.source_pour(date)
        self.verifier_elements(list(fictifs))
        manuels = [e for e in self.repo.consignations_manuelles_a(date)
                   if e.id in self.repo.reseau.lignes or e.id in self.repo.reseau.postes]
        return etat_reseau(self.repo.reseau, date, source, self.repo.dispo_a(source, date),
                           self.repo.lignes_en_evenement(date), self.repo.transits_a(date), self.mapping,
                           list(fictifs), manuels, self.sans_evenement)

    def analyser(self, date: datetime, indisponibles: list[Element], avec_chemins: bool = True) -> AnalyseN1:
        return analyse_n1(self.repo.reseau, indisponibles,
                          lambda postes: self.secours.mw(self.secours.evaluer_postes(postes, date)),
                          self.cfg["alerts"]["chemins"], avec_chemins)

    def _contraintes(self, lignes: list[str]) -> list[dict[str, Any]]:
        connues = [lg for lg in lignes if lg in self.repo.reseau.lignes]
        return self.repo.contraintes(connues)

    def situation(self, date: datetime, consignations: list[Element] = (), perte: Element | None = None,
                  avec_chemins: bool = True) -> tuple[EtatReseau, AnalyseN1, list[Alerte]]:
        """État + analyse N-1 + alertes. ``perte`` simule une seconde défaillance."""
        date = self.arrondir(date)
        fictifs = [*consignations, *([perte] if perte else [])]
        etat, indisponibles = self.etat(date, fictifs)
        analyse = self.analyser(date, indisponibles, avec_chemins)
        reference = self.analyser(date, [], False) if indisponibles else None
        alertes = construire_alertes(analyse, date, self.secours, self._contraintes, reference)
        return etat, analyse, alertes

    def simulation(self, date: datetime, consignations: list[Element] = (),
                   perte: Element | None = None) -> dict[str, Any]:
        etat, analyse, alertes = self.situation(date, consignations, perte)
        return {
            "etat": self._etat_dict(etat, analyse),
            "n1": en_dict(analyse),
            "secours": en_dict(self.secours.evaluer_postes(analyse.postes_non_alimentes, etat.datetime)),
            "alertes": en_dict(alertes),
        }

    def _etat_dict(self, etat: EtatReseau, analyse: AnalyseN1) -> dict[str, Any]:
        contraintes: dict[str, list] = {}
        for c in self._contraintes([lg.id for lg in etat.lignes if lg.etat != "disponible"]):
            contraintes.setdefault(c["ligne_id"], []).append({"numero": c["numero"], "texte": c["texte"]})
        non_alimentes = set(analyse.postes_non_alimentes)
        a_risque = {p for perte in analyse.pertes_simulees for p in perte.postes_perdus}

        def statut(poste: str) -> str:
            if poste in non_alimentes:
                return "non_alimente"
            return "risque_n1" if poste in a_risque else "alimente"

        return {
            "datetime": etat.datetime.isoformat(), "source": etat.source,
            "lignes": [{**en_dict(lg), "contraintes": contraintes.get(lg.id, [])} for lg in etat.lignes],
            "postes": [{"id": p, "alimente": p not in non_alimentes, "statut": statut(p)}
                       for p in self.repo.reseau.postes],
        }

    def etat_dict(self, date: datetime) -> dict[str, Any]:
        etat, indisponibles = self.etat(date)
        return self._etat_dict(etat, self.analyser(etat.datetime, indisponibles))

    # --- Comparaison ---------------------------------------------------------------
    def comparer(self, a: tuple[datetime, list[Element]], b: tuple[datetime, list[Element]]) -> dict[str, Any]:
        ea, na, aa = self.situation(*a)
        eb, nb, ab = self.situation(*b)
        postes = list(self.repo.reseau.postes)
        pa = {p: p not in na.postes_non_alimentes for p in postes}
        pb = {p: p not in nb.postes_non_alimentes for p in postes}
        return en_dict(comparer(ea, eb, pa, pb, aa, ab))

    # --- Événements et risques dans le temps ---------------------------------------
    def evenements(self, debut: datetime | None, fin: datetime | None) -> dict[str, Any]:
        """Événements prévus et périodes de chevauchement (plusieurs lignes hors service en même temps)."""
        evs = self.repo.evenements(debut, fin)
        bornes = sorted({e["debut"] for e in evs} | {e["fin"] for e in evs})
        chevauchements = []
        for t in bornes:
            actifs = sorted({e["ligne_id"] for e in evs if e["debut"] <= t <= e["fin"]})
            if len(actifs) < 2 or (chevauchements and chevauchements[-1]["lignes"] == actifs):
                continue
            date = datetime.fromisoformat(t)
            _, analyse, alertes = self.situation(date, [Element.ligne(lg) for lg in actifs], avec_chemins=False)
            fin_ch = min(e["fin"] for e in evs if e["ligne_id"] in actifs and e["debut"] <= t <= e["fin"])
            chevauchements.append({"debut": t, "fin": fin_ch, "lignes": actifs,
                                   "risque_n1": any(a.due_aux_consignations and a.niveau != "info" for a in alertes)})
        return {"evenements": [{**e, "coherent": bool(e["coherent"])} for e in evs],
                "chevauchements": chevauchements}

    def jours_consignes(self) -> list[str]:
        """Jours (AAAA-MM-JJ) touchés par une consignation : événement planifié, consignation saisie
        à la main, et indisponibilité de la série sans événement si elle est consignée (H4)."""
        if self.sans_evenement == "consigne":
            return sorted({*self._jours_consignes_planifies(), *self.jours_indisponibles()})
        return self._jours_consignes_planifies()

    def _jours_consignes_planifies(self) -> list[str]:
        periodes = [(e["debut"], e["fin"]) for e in self.repo.evenements()]
        periodes += self.repo.periodes_consignations_manuelles()
        jours: set[str] = set()
        for debut, fin in periodes:
            jour, dernier = datetime.fromisoformat(debut).date(), datetime.fromisoformat(fin).date()
            while jour <= dernier:
                jours.add(jour.isoformat())
                jour += timedelta(days=1)
        return sorted(jours)

    def jours_indisponibles(self) -> list[str]:
        """Jours (AAAA-MM-JJ) où au moins une ligne est indisponible une heure ou plus dans la série
        (historique et prévision), qu'une consignation l'explique ou non."""
        indispo_val = [v for v, nom in self.mapping.items() if nom != "disponible"]
        jours: set[str] = set()
        for source in self.cfg["timeline"]["sources"]:
            serie = self.repo.serie_indisponibilites(source)
            if not serie.empty:
                jours.update(ts[:10] for ts in serie.index[serie.isin(indispo_val).any(axis=1)])
        return sorted(jours)

    def risques(self, source: str) -> list[dict[str, Any]]:
        """Frise des risques sur toute une année : un point par segment homogène.

        Le réseau ne change qu'aux changements de disponibilité et la consommation qu'à
        chaque semaine : on regroupe les heures par (lignes indisponibles, semaine).
        """
        if source not in self.cfg["timeline"]["sources"]:
            raise ErreurApi("SOURCE_INCONNUE", f"Source inconnue : {source}", 404)
        serie = self.repo.serie_indisponibilites(source)
        indispo_val = {v for v, nom in self.mapping.items() if nom != "disponible"}
        segments: list[dict[str, Any]] = []
        cache: dict[tuple, dict[str, Any]] = {}
        for ts, rangee in serie.iterrows():
            date = datetime.fromisoformat(ts)
            serie = tuple(sorted(rangee.index[rangee.isin(indispo_val)]))
            manuels = tuple(sorted(e.id for e in self.repo.consignations_manuelles_a(date)))
            hs = tuple(sorted(serie + manuels))
            cle = (serie, manuels, date.isocalendar().week)
            if cle not in cache:
                # les consignations manuelles sont ajoutées par self.etat() : on ne passe que la série
                _, analyse, alertes = (self.situation(date, [Element.ligne(lg) for lg in serie], avec_chemins=False)
                                       if hs else (None, None, []))
                creees = [a for a in alertes if a.due_aux_consignations]
                cache[cle] = {
                    "lignes_indisponibles": list(hs),
                    "postes_non_alimentes": analyse.postes_non_alimentes if analyse else [],
                    "nb_alertes_creees": len(creees),
                    "niveau_max": min((a.niveau for a in creees), key=["critique", "majeur", "info"].index,
                                      default=None),
                }
            resume = cache[cle]
            fin = (date + timedelta(hours=1)).isoformat()
            if segments and segments[-1]["fin"] == date.isoformat() and all(
                    segments[-1][k] == v for k, v in resume.items()):
                segments[-1]["fin"] = fin
            else:
                segments.append({"debut": date.isoformat(), "fin": fin, **resume})
        return segments
