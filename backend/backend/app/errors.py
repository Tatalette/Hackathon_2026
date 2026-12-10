"""Erreurs de l'API au format ``{"error": {"code", "message", "details"}}``."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ErreurApi(Exception):
    def __init__(self, code: str, message: str, statut: int = 422, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code, self.message, self.statut, self.details = code, message, statut, details or {}


def _reponse(statut: int, code: str, message: str, details: Any = None) -> JSONResponse:
    return JSONResponse(status_code=statut, content={"error": {"code": code, "message": message,
                                                               "details": details or {}}})


def installer_gestionnaires(app: FastAPI) -> None:
    @app.exception_handler(ErreurApi)
    async def _erreur_api(_: Request, exc: ErreurApi) -> JSONResponse:
        return _reponse(exc.statut, exc.code, exc.message, exc.details)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        erreurs = jsonable_encoder(exc.errors(), custom_encoder={Exception: str})
        return _reponse(422, "REQUETE_INVALIDE", "Paramètres invalides", {"erreurs": erreurs})
