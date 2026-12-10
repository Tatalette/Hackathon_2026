"""Calcul des tensions du réseau HTA (15/20 kV) et analyse de la perte d'un tronçon.

Modèle (pédagogique, paramètres fictifs mais d'ordre de grandeur réaliste) :

* chaque départ part du jeu de barres d'un poste source HTA, dont la tension est tenue à une consigne
  (régleur en charge du transformateur) ;
* le réseau est exploité en **radial** : les bouclages entre départs sont des organes de manœuvre
  normalement ouverts, fermés seulement pour réalimenter une partie coupée ;
* les charges sont des puissances constantes (P, et Q = P·tan φ) aux nœuds ;
* la répartition est obtenue par la méthode itérative « descente-remontée » (backward/forward sweep),
  exacte sur un réseau radial : courants sommés vers l'amont, chutes de tension appliquées vers l'aval
  (ΔU = √3·Z·I, tensions composées).

Perte d'un tronçon : les nœuds en aval sont coupés ; on cherche un bouclage qui relie la partie
coupée à un départ sain, on le ferme et on recalcule. Si une tension passe sous le minimum admis en
secours ou si un courant dépasse la limite, on réalimente moins de nœuds (en gardant les plus proches
du bouclage) : c'est une reprise partielle.
"""

from __future__ import annotations

import math
from collections import deque
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime

SQRT3 = math.sqrt(3)

#: Profil de charge journalier (fraction de la pointe), heure 0 à 23.
PROFIL_HORAIRE = (
    0.30, 0.25, 0.22, 0.20, 0.22, 0.28, 0.45, 0.65,
    0.72, 0.68, 0.65, 0.62, 0.70, 0.65, 0.62, 0.64,
    0.70, 0.82, 0.95, 1.00, 0.92, 0.75, 0.55, 0.40,
)

# Caractéristiques des conducteurs : section (mm²) -> (résistance Ω/km en aluminium, intensité max A en aérien).
CONDUCTEURS: dict[float, tuple[float, float]] = {
    54.6: (0.63, 210), 75.5: (0.45, 260), 117.0: (0.29, 340),
    148.0: (0.23, 395), 228.0: (0.15, 510), 288.0: (0.12, 590),
}
REACTANCE_AERIEN_OHM_KM = 0.35
REACTANCE_SOUTERRAIN_OHM_KM = 0.12
FACTEUR_CUIVRE_R = 0.61         # le cuivre conduit mieux que l'aluminium
FACTEUR_CUIVRE_I = 1.25
FACTEUR_SOUTERRAIN_I = 0.80     # un câble enterré dissipe moins bien la chaleur


def caracteristiques(section_mm2: float, materiau: str, aerien: bool, longueur_km: float) -> tuple[float, float, float]:
    """(résistance Ω, réactance Ω, intensité max A) d'un tronçon."""
    r_km, i_max = CONDUCTEURS[float(section_mm2)]
    if materiau == "cuivre":
        r_km, i_max = r_km * FACTEUR_CUIVRE_R, i_max * FACTEUR_CUIVRE_I
    if not aerien:
        i_max *= FACTEUR_SOUTERRAIN_I
    x_km = REACTANCE_AERIEN_OHM_KM if aerien else REACTANCE_SOUTERRAIN_OHM_KM
    return r_km * longueur_km, x_km * longueur_km, i_max


@dataclass(frozen=True)
class Branche:
    """Tronçon (ou bouclage) entre deux nœuds."""
    id: str
    origine: str
    extremite: str
    r_ohm: float
    x_ohm: float
    i_max_a: float
    longueur_km: float = 0.0


@dataclass(frozen=True)
class Source:
    """Jeu de barres d'un poste source HTA."""
    id: str
    u_nom_kv: float
    consigne_pu: float = 1.03


@dataclass(frozen=True)
class LimitesHTA:
    u_min_normal_pu: float = 0.95     # en dessous : tension basse (vigilance)
    u_min_secours_pu: float = 0.90    # en dessous : inacceptable, même en secours
    u_max_pu: float = 1.05
    charge_vigilance: float = 0.90    # fraction de l'intensité max
    charge_max: float = 1.00
    cos_phi: float = 0.93

    @classmethod
    def depuis_config(cls, cfg_hta: Mapping) -> LimitesHTA:
        t, i = cfg_hta.get("tension", {}), cfg_hta.get("intensite", {})
        return cls(t.get("min_normal_pu", 0.95), t.get("min_secours_pu", 0.90), t.get("max_pu", 1.05),
                   i.get("vigilance", 0.90), i.get("max", 1.00), cfg_hta.get("cos_phi", 0.93))


@dataclass(frozen=True)
class ReseauHTA:
    sources: dict[str, Source]
    troncons: dict[str, Branche]
    bouclages: dict[str, Branche]          # normalement ouverts
    charges_pointe_kw: dict[str, float]    # nœud -> puissance de pointe
    clients: dict[str, int] = field(default_factory=dict)  # nœud -> clients BT desservis

    def u_nom(self, source_id: str) -> float:
        return self.sources[source_id].u_nom_kv


def facteur_charge(instant: datetime, facteur_semaine: float = 1.0) -> float:
    """Profil horaire × facteur de la semaine (consommation de la semaine / pointe annuelle)."""
    return PROFIL_HORAIRE[instant.hour] * facteur_semaine


@dataclass(frozen=True)
class ModeleHTA:
    """Réseau HTA et ce qu'il faut pour en déduire les charges à un instant donné."""
    reseau: ReseauHTA
    poste_htb_de_noeud: dict[str, str]                 # nœud -> poste HTB d'alimentation normale
    facteurs_semaine: dict[str, dict[int, float]]      # poste HTB -> {semaine ISO: conso / pointe}
    depart_de_troncon: dict[str, str]
    troncons_par_depart: dict[str, list[str]]          # dans l'ordre, depuis le poste source

    def charges(self, instant: datetime) -> dict[str, float]:
        semaine = instant.isocalendar().week
        return {n: p * facteur_charge(instant, self.facteurs_semaine.get(self.poste_htb_de_noeud.get(n, ""),
                                                                           {}).get(semaine, 1.0))
                for n, p in self.reseau.charges_pointe_kw.items()}


# ---------------------------------------------------------------------------------------------
# Répartition de charge sur un arbre
# ---------------------------------------------------------------------------------------------

@dataclass
class EtatHTA:
    """Résultat d'un calcul : tensions aux nœuds alimentés, courants et transits des branches fermées."""
    tension_kv: dict[str, float]                 # nœud alimenté -> tension composée (kV)
    tension_pu: dict[str, float]
    source_de: dict[str, str]                    # nœud alimenté -> poste source qui l'alimente
    intensite_a: dict[str, float]                # branche fermée -> courant (A)
    transit_kw: dict[str, float]                 # branche fermée -> puissance active entrant côté amont
    charge: dict[str, float]                     # branche fermée -> I / I max
    bouclages_fermes: list[str] = field(default_factory=list)
    noeuds_coupes: set[str] = field(default_factory=set)

    def u_min_pu(self, noeuds: Iterable[str] | None = None) -> float | None:
        vals = [self.tension_pu[n] for n in (noeuds if noeuds is not None else self.tension_pu) if n in self.tension_pu]
        return min(vals) if vals else None


Parents = dict[str, tuple[str, Branche]]


def _arbres(sources: Iterable[str],
            branches: Iterable[Branche]) -> tuple[Parents, dict[str, str], dict[str, list[str]]]:
    """Parcours en largeur depuis les sources : parent (nœud, branche) de chaque nœud atteint, source, ordre."""
    voisins: dict[str, list[tuple[str, Branche]]] = {}
    for b in branches:
        voisins.setdefault(b.origine, []).append((b.extremite, b))
        voisins.setdefault(b.extremite, []).append((b.origine, b))
    sources = list(sources)
    jeux_de_barres = set(sources)
    parent: Parents = {}
    source_de: dict[str, str] = {}
    ordre: dict[str, list[str]] = {}
    for s in sources:
        if s in source_de:
            continue
        source_de[s], ordre[s] = s, [s]
        file = deque([s])
        while file:
            n = file.popleft()
            for v, b in voisins.get(n, []):
                if v in source_de:
                    if parent.get(n, (None,))[0] != v:
                        raise ValueError(f"Réseau non radial : boucle fermée par {b.id}")
                    continue
                if v in jeux_de_barres:
                    raise ValueError(f"Deux postes sources reliés par {b.id}")
                source_de[v], parent[v] = s, (n, b)
                ordre[s].append(v)
                file.append(v)
    return parent, source_de, ordre


def repartition(reseau: ReseauHTA, charges_kw: Mapping[str, float], branches_fermees: Iterable[Branche],
                limites: LimitesHTA = LimitesHTA(), iterations: int = 30, tolerance_kv: float = 1e-6) -> EtatHTA:
    """Tensions et courants sur les branches fermées (doivent former une forêt, une source par arbre)."""
    branches = list(branches_fermees)
    parent, source_de, ordres = _arbres(reseau.sources, branches)
    tan_phi = math.tan(math.acos(limites.cos_phi))
    tension: dict[str, complex] = {}
    courant: dict[str, complex] = {}
    for s, ordre in ordres.items():
        u0 = reseau.sources[s].u_nom_kv * reseau.sources[s].consigne_pu
        u = {n: complex(u0, 0) for n in ordre}
        for _ in range(iterations):
            # Remontée : courant injecté par chaque charge, sommé vers l'amont (A ; S en kVA, U en kV).
            i_noeud = {}
            for n in ordre:
                p = charges_kw.get(n, 0.0)
                s_kva = complex(p, p * tan_phi)
                i_noeud[n] = (s_kva / (SQRT3 * u[n])).conjugate()
            i_branche: dict[str, complex] = {}
            cumul = dict(i_noeud)
            for n in reversed(ordre[1:]):
                amont, b = parent[n]
                i_branche[b.id] = cumul[n]
                cumul[amont] += cumul[n]
            # Descente : chute de tension dans chaque branche (V), convertie en kV.
            ecart = 0.0
            for n in ordre[1:]:
                amont, b = parent[n]
                nouveau = u[amont] - SQRT3 * complex(b.r_ohm, b.x_ohm) * i_branche[b.id] / 1000
                ecart = max(ecart, abs(nouveau - u[n]))
                u[n] = nouveau
            if ecart < tolerance_kv:
                break
        tension.update(u)
        courant.update(i_branche if len(ordre) > 1 else {})
    tension_kv = {n: abs(v) for n, v in tension.items()}
    par_id = {b.id: b for b in branches}
    transit: dict[str, float] = {}
    for amont, b in parent.values():
        transit[b.id] = (SQRT3 * tension[amont] * courant[b.id].conjugate()).real
    return EtatHTA(
        tension_kv=tension_kv,
        tension_pu={n: tension_kv[n] / reseau.u_nom(source_de[n]) for n in tension_kv},
        source_de=source_de,
        intensite_a={k: abs(i) for k, i in courant.items()},
        transit_kw=transit,
        charge={k: abs(i) / par_id[k].i_max_a for k, i in courant.items()},
    )


# ---------------------------------------------------------------------------------------------
# Indisponibilités et reprise par bouclage
# ---------------------------------------------------------------------------------------------

def _respecte(etat: EtatHTA, branches: list[Branche], noeuds: set[str], limites: LimitesHTA) -> bool:
    """Limites respectées sur un sous-ensemble du réseau (la partie concernée par une reprise)."""
    if any(etat.tension_pu[n] < limites.u_min_secours_pu for n in noeuds if n in etat.tension_pu):
        return False
    return all(etat.charge.get(b.id, 0.0) <= limites.charge_max
               for b in branches if b.origine in noeuds and b.extremite in noeuds)


def etat_reseau(reseau: ReseauHTA, charges_kw: Mapping[str, float], hors_service: Iterable[str] = (),
                limites: LimitesHTA = LimitesHTA(), avec_reprise: bool = True) -> EtatHTA:
    """État avec des tronçons hors service ; les parties coupées sont réalimentées si possible."""
    hs = set(hors_service)
    inconnus = hs - set(reseau.troncons)
    if inconnus:
        raise KeyError(f"Tronçon(s) inconnu(s) : {', '.join(sorted(inconnus))}")
    fermees = [b for k, b in sorted(reseau.troncons.items()) if k not in hs]
    etat = repartition(reseau, charges_kw, fermees, limites)
    tous = {n for b in reseau.troncons.values() for n in (b.origine, b.extremite)} | set(reseau.sources)
    coupes = tous - set(etat.tension_kv)
    etat.noeuds_coupes = coupes
    if not avec_reprise or not coupes:
        return etat

    retenues = [b for b in fermees if b.origine not in coupes and b.extremite not in coupes]
    fermes: list[str] = []
    for zone in _composantes(coupes, fermees):
        meilleur: tuple[tuple[int, float], list[Branche], Branche] | None = None
        for bc in sorted(reseau.bouclages.values(), key=lambda b: b.id):
            if (bc.origine in zone) == (bc.extremite in zone):
                continue
            entree, cote_sain = (bc.origine, bc.extremite) if bc.origine in zone else (bc.extremite, bc.origine)
            if cote_sain not in etat.tension_kv:
                continue
            proches = _ordre_depuis(entree, zone, fermees)
            # On réalimente le plus de nœuds possible ; on retire d'abord les plus éloignés du bouclage.
            for k in range(len(proches), 0, -1):
                garde = set(proches[:k])
                internes = [b for b in fermees if b.origine in garde and b.extremite in garde]
                essai = repartition(reseau, charges_kw, [*retenues, *internes, bc], limites)
                source = essai.source_de[cote_sain]
                concernes = {n for n, s in essai.source_de.items() if s == source}
                if _respecte(essai, [*retenues, *internes, bc], concernes, limites):
                    cle = (k, essai.u_min_pu(garde) or 0.0)
                    if meilleur is None or cle > meilleur[0]:
                        meilleur = (cle, internes, bc)
                    break
        if meilleur:
            retenues += [*meilleur[1], meilleur[2]]
            fermes.append(meilleur[2].id)
    if not fermes:
        return etat
    final = repartition(reseau, charges_kw, retenues, limites)
    final.bouclages_fermes = fermes
    final.noeuds_coupes = tous - set(final.tension_kv)
    return final


def _composantes(noeuds: set[str], branches: list[Branche]) -> list[set[str]]:
    """Parties connexes d'un ensemble de nœuds (par les branches entre deux nœuds de l'ensemble)."""
    voisins: dict[str, set[str]] = {n: set() for n in noeuds}
    for b in branches:
        if b.origine in noeuds and b.extremite in noeuds:
            voisins[b.origine].add(b.extremite)
            voisins[b.extremite].add(b.origine)
    vus: set[str] = set()
    zones = []
    for n in sorted(noeuds):
        if n in vus:
            continue
        zone, pile = set(), [n]
        while pile:
            m = pile.pop()
            if m not in zone:
                zone.add(m)
                pile.extend(voisins[m] - zone)
        vus |= zone
        zones.append(zone)
    return zones


def _ordre_depuis(depart: str, zone: set[str], branches: list[Branche]) -> list[str]:
    """Nœuds de la zone par distance croissante (en tronçons) depuis ``depart`` : tout préfixe est connexe."""
    voisins: dict[str, list[str]] = {}
    for b in branches:
        if b.origine in zone and b.extremite in zone:
            voisins.setdefault(b.origine, []).append(b.extremite)
            voisins.setdefault(b.extremite, []).append(b.origine)
    ordre, vus, file = [], {depart}, deque([depart])
    while file:
        n = file.popleft()
        ordre.append(n)
        for v in sorted(voisins.get(n, [])):
            if v not in vus:
                vus.add(v)
                file.append(v)
    return ordre


# ---------------------------------------------------------------------------------------------
# Analyse de la perte d'un tronçon (comparaison avant / après)
# ---------------------------------------------------------------------------------------------

def statut_tension(u_pu: float | None, limites: LimitesHTA) -> str:
    if u_pu is None:
        return "coupe"
    if u_pu < limites.u_min_secours_pu:
        return "critique"
    if u_pu < limites.u_min_normal_pu or u_pu > limites.u_max_pu:
        return "vigilance"
    return "normal"


def statut_charge(charge: float | None, limites: LimitesHTA) -> str:
    if charge is None:
        return "hors_tension"
    if charge > limites.charge_max:
        return "critique"
    if charge >= limites.charge_vigilance:
        return "vigilance"
    return "normal"


_GRAVITE = {"normal": 0, "vigilance": 1, "critique": 2, "coupe": 3}


@dataclass
class AnalysePerte:
    troncon: str
    avant: EtatHTA
    sans_reprise: EtatHTA
    apres: EtatHTA
    noeuds_coupes_sans_reprise: set[str]
    noeuds_realimentes: set[str]
    noeuds_coupes: set[str]

    def clients(self, reseau: ReseauHTA, noeuds: Iterable[str]) -> int:
        return sum(reseau.clients.get(n, 0) for n in noeuds)

    def puissance_kw(self, charges_kw: Mapping[str, float], noeuds: Iterable[str]) -> float:
        return sum(charges_kw.get(n, 0.0) for n in noeuds)

    def statut(self, limites: LimitesHTA, noeuds: Iterable[str] | None = None,
               branches: Iterable[str] | None = None) -> str:
        """Pire situation après reprise (coupure > critique > vigilance > normal), sur la partie indiquée."""
        if self.noeuds_coupes:
            return "coupe"
        tensions = [self.apres.tension_pu[n] for n in (noeuds if noeuds is not None else self.apres.tension_pu)
                    if n in self.apres.tension_pu]
        charges = [self.apres.charge[k] for k in (branches if branches is not None else self.apres.charge)
                   if k in self.apres.charge]
        pire = max((statut_tension(u, limites) for u in tensions), key=_GRAVITE.get, default="normal")
        if any(c > limites.charge_max for c in charges):
            pire = max(pire, "critique", key=_GRAVITE.get)
        elif any(c >= limites.charge_vigilance for c in charges):
            pire = max(pire, "vigilance", key=_GRAVITE.get)
        return pire


def analyser_perte(reseau: ReseauHTA, charges_kw: Mapping[str, float], troncon: str,
                   limites: LimitesHTA = LimitesHTA(), deja_hors_service: Iterable[str] = ()) -> AnalysePerte:
    """Compare l'état avant la perte, juste après (sans manœuvre) et après reprise par bouclage."""
    hs = set(deja_hors_service)
    avant = etat_reseau(reseau, charges_kw, hs, limites)
    sans = etat_reseau(reseau, charges_kw, hs | {troncon}, limites, avec_reprise=False)
    apres = etat_reseau(reseau, charges_kw, hs | {troncon}, limites)
    perdus = set(sans.noeuds_coupes) - set(avant.noeuds_coupes)
    return AnalysePerte(troncon, avant, sans, apres, perdus,
                        perdus & set(apres.tension_kv), perdus - set(apres.tension_kv))
