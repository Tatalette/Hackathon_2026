"""Client Open-Meteo (https://open-meteo.com, gratuit, sans clé) : météo horaire d'une période.

Seuls les points d'une grille régulière sont envoyés, jamais les positions des postes. Les
réponses sont conservées dans la base météo (voir ``meteo_repo``), pas par ce client.

Le service compte un appel par point et par tranche de 14 jours demandés ; l'offre gratuite en
accepte 600 par minute. Le client découpe donc les périodes en tranches de 14 jours au plus et
attend, si besoin, pour rester sous ``appels_par_minute``.
"""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any

import httpx
import numpy as np

from ..core.meteo import VARIABLES, GrilleMeteo

TAILLE_LOT = 100      # points par requête (limite la longueur de l'URL)
JOURS_PAR_APPEL = 14  # au-delà, Open-Meteo compte plusieurs appels par point


class MeteoIndisponible(RuntimeError):
    """Le service météo n'a pas répondu et la base météo ne couvre pas la période."""


class Limiteur:
    """Garde le nombre d'appels comptés sur une minute glissante sous ``par_minute``."""

    def __init__(self, par_minute: int, horloge: Callable[[], float] = time.monotonic,
                 dormir: Callable[[float], None] = time.sleep):
        self.par_minute = par_minute
        self.horloge, self.dormir = horloge, dormir
        self._appels: deque[tuple[float, int]] = deque()
        self._verrou = threading.Lock()

    def attendre(self, poids: int) -> None:
        with self._verrou:
            while True:
                maintenant = self.horloge()
                while self._appels and maintenant - self._appels[0][0] >= 60:
                    self._appels.popleft()
                if not self._appels or sum(p for _, p in self._appels) + poids <= self.par_minute:
                    self._appels.append((maintenant, poids))
                    return
                self.dormir(60 - (maintenant - self._appels[0][0]) + 0.1)


class ClientOpenMeteo:
    def __init__(self, cfg_meteo: dict[str, Any], http: httpx.Client | None = None, limiteur: Limiteur | None = None):
        self.cfg = cfg_meteo
        self.http = http or httpx.Client(timeout=float(cfg_meteo.get("timeout_s", 30)))
        self.limiteur = limiteur or Limiteur(int(cfg_meteo.get("appels_par_minute", 500)))

    @property
    def modele(self) -> str:
        return f"open-meteo:{self.cfg.get('models', 'best_match')}"

    def _params(self, lats: list[float], lons: list[float], debut: date, fin: date) -> dict[str, str]:
        return {
            "latitude": ",".join(f"{x:.4f}" for x in lats),
            "longitude": ",".join(f"{x:.4f}" for x in lons),
            "hourly": ",".join(VARIABLES),
            "start_date": debut.isoformat(),
            "end_date": fin.isoformat(),
            "timezone": self.cfg.get("timezone", "Europe/Paris"),
            "models": self.cfg.get("models", "best_match"),
            "wind_speed_unit": "kmh",
        }

    def _appeler(self, params: dict[str, str]) -> list[dict[str, Any]]:
        rep = self.http.get(self.cfg["api_url"], params=params)
        rep.raise_for_status()
        corps = rep.json()
        return corps if isinstance(corps, list) else [corps]

    def periode(self, lats: np.ndarray, lons: np.ndarray, debut: date, fin: date) -> GrilleMeteo:
        """Météo horaire des jours ``debut`` à ``fin`` (inclus) sur la grille ``lats`` × ``lons``.

        Lève ``MeteoIndisponible`` si le service ne répond pas ou répond de façon incomplète.
        """
        if (fin - debut).days >= JOURS_PAR_APPEL:
            raise ValueError(f"au plus {JOURS_PAR_APPEL} jours par appel")
        points = [(float(la), float(lo)) for la in lats for lo in lons]
        reponses: list[dict[str, Any]] = []
        try:
            for k in range(0, len(points), TAILLE_LOT):
                lot = points[k:k + TAILLE_LOT]
                self.limiteur.attendre(len(lot) * math.ceil(((fin - debut).days + 1) / JOURS_PAR_APPEL))
                reponses += self._appeler(self._params([p[0] for p in lot], [p[1] for p in lot], debut, fin))
        except (httpx.HTTPError, ValueError) as exc:
            raise MeteoIndisponible(f"Open-Meteo injoignable : {exc}") from exc
        if len(reponses) != len(points):
            raise MeteoIndisponible(f"réponse incomplète : {len(reponses)} points sur {len(points)}")
        return self._grille(reponses, lats, lons)

    def _grille(self, reponses: list[dict[str, Any]], lats: np.ndarray, lons: np.ndarray) -> GrilleMeteo:
        """Les réponses arrivent dans l'ordre des points demandés (latitude puis longitude)."""
        instants = tuple(datetime.fromisoformat(t) for t in reponses[0]["hourly"]["time"])
        champs = {}
        for v in VARIABLES:
            valeurs = [[np.nan if x is None else x for x in r["hourly"].get(v, [None] * len(instants))]
                       for r in reponses]
            champs[v] = np.array(valeurs, dtype=float).reshape(len(lats), len(lons), len(instants)).transpose(2, 0, 1)
        return GrilleMeteo(instants, lats, lons, champs, "prevision", self.modele)


def tranches(debut: date, fin: date, jours: int = JOURS_PAR_APPEL) -> list[tuple[date, date]]:
    """Découpe ``debut``..``fin`` (inclus) en tranches d'au plus ``jours`` jours, de la plus récente
    à la plus ancienne."""
    out = []
    while fin >= debut:
        d = max(debut, fin - timedelta(days=jours - 1))
        out.append((d, fin))
        fin = d - timedelta(days=1)
    return out
