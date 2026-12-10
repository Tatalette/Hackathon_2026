"""Temps d'accès des équipes d'intervention aux postes coupés.

Deux modes (``simulation.circulation.mode``) :
* ``estimation`` (défaut, hors ligne) : distance à vol d'oiseau × coefficient de sinuosité des routes
  corses, à une vitesse moyenne ; aucune donnée ne sort de l'application ;
* ``osrm`` : itinéraire routier réel par le service OSRM (OpenStreetMap). Par confidentialité, la
  position du poste est arrondie (``arrondi_deg``) avant l'envoi ; en cas d'échec, repli sur l'estimation.

Si le poste est dans la zone sinistrée, la durée est multipliée par ``penalite_zone`` (routes
encombrées, coupées ou dangereuses). Les centres d'intervention sont déclarés dans la configuration.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import httpx

from ...core.catastrophe import distance_km

LOG = logging.getLogger(__name__)


@dataclass(frozen=True)
class Trajet:
    poste_id: str
    depart: str
    distance_km: float
    duree_min: float
    zone_sinistree: bool
    source: str

    def to_dict(self) -> dict[str, Any]:
        return self.__dict__.copy()


class ServiceCirculation:
    def __init__(self, cfg_circulation: dict[str, Any], http: httpx.Client | None = None):
        self.cfg = cfg_circulation
        self.http = http
        self._cache: dict[tuple, tuple[float, float]] = {}

    def _estimer(self, a: tuple[float, float], b: tuple[float, float]) -> tuple[float, float]:
        km = distance_km(*a, *b) * float(self.cfg.get("sinuosite", 1.4))
        return km, km / float(self.cfg.get("vitesse_kmh", 50)) * 60

    def _osrm(self, a: tuple[float, float], b: tuple[float, float]) -> tuple[float, float] | None:
        arrondi = float(self.cfg.get("arrondi_deg", 0.05))
        b = (round(b[0] / arrondi) * arrondi, round(b[1] / arrondi) * arrondi)
        cle = (a, b)
        if cle in self._cache:
            return self._cache[cle]
        url = f"{self.cfg['osrm_url'].rstrip('/')}/route/v1/driving/{a[1]:.4f},{a[0]:.4f};{b[1]:.4f},{b[0]:.4f}"
        try:
            client = self.http or httpx.Client(timeout=float(self.cfg.get("timeout_s", 5)))
            r = client.get(url, params={"overview": "false"})
            r.raise_for_status()
            route = r.json()["routes"][0]
            self._cache[cle] = (route["distance"] / 1000, route["duration"] / 60)
            return self._cache[cle]
        except (httpx.HTTPError, KeyError, IndexError, ValueError) as exc:
            LOG.warning("OSRM indisponible (%s) : estimation utilisée", exc)
            return None

    def trajet(self, poste_id: str, position: tuple[float, float], centre: tuple[float, float],
               rayon_km: float) -> Trajet:
        """Trajet depuis le centre d'intervention le plus proche situé hors de la zone sinistrée."""
        bases = self.cfg["centres_intervention"]
        hors_zone = {n: tuple(p) for n, p in bases.items() if distance_km(*centre, *p) > rayon_km} or \
            {n: tuple(p) for n, p in bases.items()}
        nom, depart = min(hors_zone.items(), key=lambda kv: distance_km(*kv[1], *position))
        source, resultat = "estimation", None
        if self.cfg.get("mode") == "osrm":
            resultat = self._osrm(depart, position)
            source = "osrm" if resultat else "estimation"
        km, minutes = resultat or self._estimer(depart, position)
        dans_zone = distance_km(*centre, *position) <= rayon_km
        if dans_zone:
            minutes *= float(self.cfg.get("penalite_zone", 1.5))
        return Trajet(poste_id, nom, round(km, 1), round(minutes, 0), dans_zone, source)
