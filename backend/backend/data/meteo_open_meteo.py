"""Client des prévisions Open-Meteo (https://open-meteo.com, gratuit, sans clé).

Seuls les points d'une grille régulière sont envoyés, jamais les positions des postes. Les
réponses sont mises en cache sur disque (``cache_ttl_min``) ; si le service est injoignable, un
cache périmé est réutilisé plutôt que d'échouer.
"""

from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
import numpy as np

from ..core.meteo import VARIABLES, GrilleMeteo

TAILLE_LOT = 100  # points par requête (limite la longueur de l'URL)


class MeteoIndisponible(RuntimeError):
    """Le service météo n'a pas répondu et aucun cache n'est disponible."""


class ClientOpenMeteo:
    def __init__(self, cfg_meteo: dict[str, Any], dossier_cache: Path, http: httpx.Client | None = None):
        self.cfg = cfg_meteo
        self.cache = dossier_cache
        self.http = http or httpx.Client(timeout=float(cfg_meteo.get("timeout_s", 20)))

    def _params(self, lats: list[float], lons: list[float]) -> dict[str, str]:
        return {
            "latitude": ",".join(f"{x:.4f}" for x in lats),
            "longitude": ",".join(f"{x:.4f}" for x in lons),
            "hourly": ",".join(VARIABLES),
            "forecast_days": str(self.cfg.get("forecast_days", 3)),
            "timezone": self.cfg.get("timezone", "Europe/Paris"),
            "models": self.cfg.get("models", "best_match"),
            "wind_speed_unit": "kmh",
        }

    def _appeler(self, params: dict[str, str]) -> list[dict[str, Any]]:
        rep = self.http.get(self.cfg["api_url"], params=params)
        rep.raise_for_status()
        corps = rep.json()
        return corps if isinstance(corps, list) else [corps]

    def previsions(self, lats: np.ndarray, lons: np.ndarray) -> GrilleMeteo:
        """Prévisions horaires sur la grille ``lats`` × ``lons``."""
        points = [(float(la), float(lo)) for la in lats for lo in lons]
        cle = hashlib.sha256(json.dumps([points, self._params([0], [0])]).encode()).hexdigest()[:16]
        fichier = self.cache / f"open_meteo_{cle}.json"
        ttl = float(self.cfg.get("cache_ttl_min", 60)) * 60
        if fichier.exists() and time.time() - fichier.stat().st_mtime < ttl:
            return self._grille(json.loads(fichier.read_text()), lats, lons)
        try:
            reponses: list[dict[str, Any]] = []
            for k in range(0, len(points), TAILLE_LOT):
                lot = points[k:k + TAILLE_LOT]
                reponses += self._appeler(self._params([p[0] for p in lot], [p[1] for p in lot]))
        except (httpx.HTTPError, ValueError) as exc:
            if fichier.exists():  # cache périmé plutôt que rien
                return self._grille(json.loads(fichier.read_text()), lats, lons)
            raise MeteoIndisponible(f"Open-Meteo injoignable : {exc}") from exc
        if len(reponses) != len(points):
            raise MeteoIndisponible(f"réponse incomplète : {len(reponses)} points sur {len(points)}")
        self.cache.mkdir(parents=True, exist_ok=True)
        fichier.write_text(json.dumps(reponses))
        return self._grille(reponses, lats, lons)

    def _grille(self, reponses: list[dict[str, Any]], lats: np.ndarray, lons: np.ndarray) -> GrilleMeteo:
        """Les réponses arrivent dans l'ordre des points demandés (latitude puis longitude)."""
        instants = tuple(datetime.fromisoformat(t) for t in reponses[0]["hourly"]["time"])
        champs = {}
        for v in VARIABLES:
            valeurs = [[np.nan if x is None else x for x in r["hourly"].get(v, [None] * len(instants))]
                       for r in reponses]
            champs[v] = np.array(valeurs, dtype=float).reshape(len(lats), len(lons), len(instants)).transpose(2, 0, 1)
        return GrilleMeteo(instants, lats, lons, champs, "prevision", f"open-meteo:{self.cfg.get('models')}")
