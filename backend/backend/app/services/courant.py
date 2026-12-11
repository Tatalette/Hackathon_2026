"""Courant : moteur LLM qui lit une question sur la carte du réseau — PRÉPARÉ, NON ACTIVÉ.

Courant ne dessine pas de carte : il pilote la carte principale du front. Le LLM choisit seulement
ce qu'il faut montrer (``intention``), repère la commune citée (``lieu``) et écrit les textes.
Les chiffres viennent des faits calculés par le front à partir des données, jamais du modèle ;
la liste des lignes, les couleurs et le cadrage sont recalculés par le front après réception.

Activation (côté serveur uniquement, la clé ne va jamais dans le front) :
  1. ``uv add anthropic``
  2. ``COURANT_LLM_ACTIF=true`` et ``ANTHROPIC_API_KEY=...`` dans l'environnement du backend
     (ou un profil ``ant auth login`` sur la machine qui fait tourner l'API) ;
  3. côté front : ``VITE_COURANT_MOTEUR=serveur``.
Sans cela, ``POST /courant/spec`` répond 503 et le front reste sur le moteur par mots-clés.
"""

from __future__ import annotations

import json
import os
from typing import Literal

from pydantic import BaseModel, Field

from ..errors import ErreurApi

MODELE = os.environ.get("COURANT_LLM_MODELE", "claude-opus-5-5")


class LigneHorsService(BaseModel):
    nom: str = Field(max_length=120)
    etat: str = Field(max_length=60)


class RafaleLigne(BaseModel):
    nom: str = Field(max_length=120)
    kmh: float = Field(ge=0, le=400)


class SeuilsRafales(BaseModel):
    vigilance: float = Field(ge=0, le=400)
    critique: float = Field(ge=0, le=400)


class Faits(BaseModel):
    """Résumé chiffré calculé par le front (``calculerFaits``) : seule source des chiffres."""

    date_etat: str | None = Field(default=None, max_length=40, description="date de la timeline")
    nb_postes: int = Field(ge=0, le=10_000)
    liaisons_par_tension_kv: dict[str, int] = Field(max_length=10)
    hors_service: list[LigneHorsService] = Field(max_length=10)
    seuils_rafales_kmh: SeuilsRafales
    rafales_demain: list[RafaleLigne] = Field(max_length=10)
    communes_des_postes: list[str] = Field(max_length=200)


class SpecIn(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    faits: Faits


class SpecVisualisation(BaseModel):
    """Ce que la carte doit montrer et les textes de la réponse."""

    intention: Literal["reseau", "vent", "etat", "lieu", "inconnu"]
    titre: str = Field(max_length=120)
    reponse: str = Field(max_length=400, description="une ou deux phrases qui répondent, en langage courant")
    relances: list[str] = Field(max_length=4, description="0 à 4 questions de relance, 120 caractères max")
    lieu: str | None = Field(default=None, max_length=80, description="commune citée dans la question")


SYSTEME = """Tu es le moteur de Courant, l'assistant de la carte du réseau haute tension (HTB) \
d'EDF en Corse. L'utilisateur pose une question ; la carte, déjà affichée, s'adapte à ta réponse.

Tu ne dessines rien toi-même : tu choisis ce que la carte doit montrer et tu écris les textes.
- « reseau » : le réseau coloré par niveau de tension (lignes 90 kV, liaisons SACOI 200 kV continu \
et SARCO 150 kV vers la Sardaigne).
- « vent » : les lignes colorées selon les rafales prévues demain.
- « etat » : les lignes hors service à la date choisie sur la timeline.
- « lieu » : le réseau autour d'une commune ; renseigne alors « lieu ».
- « inconnu » : la question ne correspond à rien de cela ; dis-le simplement et propose des relances.
Si la question cite une commune avec « vent » ou « etat », garde cette intention et renseigne « lieu ».

Règles :
- Tout chiffre, nom de ligne ou date que tu écris doit figurer tel quel dans les faits fournis.
- Français courant, phrases courtes, sans jargon inutile ni emoji. Espace insécable avant « ? : ; » \
et entre un nombre et son unité.
- « titre » : quelques mots. « reponse » : une ou deux phrases qui répondent directement. \
« relances » : 2 questions courtes que l'utilisateur pourrait poser ensuite."""


def generer_spec(entree: SpecIn) -> SpecVisualisation:
    if os.environ.get("COURANT_LLM_ACTIF", "").lower() != "true":
        raise ErreurApi("COURANT_LLM_INACTIF", "Le moteur LLM de Courant n'est pas activé "
                        "(COURANT_LLM_ACTIF=true côté backend).", 503)
    try:
        import anthropic  # dépendance optionnelle : installée seulement à l'activation
    except ImportError as exc:
        raise ErreurApi("COURANT_LLM_INDISPONIBLE", "Le paquet « anthropic » n'est pas installé "
                        "(uv add anthropic).", 503) from exc

    client = anthropic.Anthropic()  # clé lue dans l'environnement du serveur (ANTHROPIC_API_KEY)
    contenu = (f"Faits (seule source des chiffres) :\n{entree.faits.model_dump_json(indent=2)}\n\n"
               f"Question de l'utilisateur :\n{json.dumps(entree.question, ensure_ascii=False)}")
    try:
        reponse = client.beta.messages.parse(
            model=MODELE,
            max_tokens=16000,
            output_config={"effort": "low"},  # tâche courte et cadrée
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",  # en cas de refus, l'API relance sur un modèle de repli
            system=SYSTEME,
            messages=[{"role": "user", "content": contenu}],
            output_format=SpecVisualisation,
        )
    except anthropic.AuthenticationError as exc:
        raise ErreurApi("COURANT_LLM_CLE", "Clé d'API du LLM absente ou invalide côté serveur.", 503) from exc
    except anthropic.RateLimitError as exc:
        raise ErreurApi("COURANT_LLM_QUOTA", "Trop de requêtes vers le LLM, réessayez plus tard.", 503) from exc
    except anthropic.APIStatusError as exc:
        raise ErreurApi("COURANT_LLM_ERREUR", f"Le LLM a répondu HTTP {exc.status_code}.", 502) from exc
    except anthropic.APIConnectionError as exc:
        raise ErreurApi("COURANT_LLM_INJOIGNABLE", "Le LLM est injoignable.", 502) from exc

    if reponse.stop_reason == "refusal" or reponse.parsed_output is None:
        raise ErreurApi("COURANT_LLM_REFUS", "Le LLM n'a pas produit de spec exploitable.", 502,
                        {"stop_reason": reponse.stop_reason})
    return reponse.parsed_output


# ---------------------------------------------------------------------------
# /courant/ask — réponse enrichie par la base de données
# ---------------------------------------------------------------------------

class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    datetime: str = Field(max_length=30, description="ISO 8601 de la timeline")
    consignations: list[dict] = Field(default_factory=list, max_length=48)


class AskResponse(BaseModel):
    intention: Literal["reseau", "vent", "etat", "lieu", "alerte", "secours", "comparaison", "inconnu"]
    titre: str = Field(max_length=160)
    reponse: str = Field(max_length=1500)
    relances: list[str] = Field(max_length=4)
    lieu: str | None = Field(default=None, max_length=80)
    donnees: dict = Field(default_factory=dict, description="Données structurées pour le front")


SYSTEME_ASK = """Tu es Courant, l'assistant du réseau électrique haute tension (HTB) d'EDF en Corse.
Tu réponds aux questions sur le réseau en t'appuyant UNIQUEMENT sur les données fournies ci-dessous.

Tu peux répondre sur :
- « reseau » : description du réseau (postes, lignes, tensions)
- « etat » : état actuel du réseau (lignes hors service, disponibles)
- « alerte » : alertes N-1, risques, postes non alimentés, points uniques de défaillance
- « secours » : capacité de secours des postes (conso, reprise, déficit)
- « lieu » : réseau autour d'une commune ; renseigne « lieu »
- « vent » : prévisions de vent sur les lignes
- « comparaison » : comparaison entre deux situations
- « inconnu » : la question ne correspond à rien de cela

Règles strictes :
- Tout chiffre que tu cites DOIT figurer dans les données fournies. N'invente JAMAIS de chiffre.
- Français courant, phrases courtes, pas d'emoji.
- « titre » : quelques mots. « reponse » : 1 à 4 phrases qui répondent directement.
- « relances » : 2 à 3 questions courtes que l'utilisateur pourrait poser ensuite.
- Dans « donnees », mets les identifiants de lignes/postes concernés pour que le front puisse \
agir sur la carte : { "lignes_surbrillance": [...], "postes_concernes": [...] }
- Espace insécable avant « ? : ; » et entre un nombre et son unité."""


def construire_contexte_base(service, date_str: str, consignations_core: list) -> dict:
    """Construit un contexte riche à partir de la base de données."""
    from datetime import datetime as dt
    date = service.arrondir(dt.fromisoformat(date_str))
    etat, analyse, alertes = service.situation(date, consignations_core)
    from ...core.models import en_dict

    hors_service = [{"id": lg.id, "etat": lg.etat, "origine": lg.origine,
                     "transit_mw": lg.transit_mw} for lg in etat.lignes if lg.etat != "disponible"]

    postes_non_alim = analyse.postes_non_alimentes
    pertes = [{"element": en_dict(p.element), "postes_perdus": p.postes_perdus,
               "mw_perdus": round(p.mw_perdus, 1)} for p in analyse.pertes_simulees]
    spof = [{"liaison": p.liaison, "circuits_restants": p.circuits_restants,
             "postes_dependants": p.postes_dependants} for p in analyse.points_uniques_defaillance]
    alertes_dict = en_dict(alertes)

    secours_data = []
    if postes_non_alim:
        secours_eval = service.secours.evaluer_postes(postes_non_alim, date)
        secours_data = en_dict(secours_eval)

    evs = service.repo.evenements(None, None)
    evenements = [{"ligne_id": e["ligne_id"], "debut": e["debut"], "fin": e["fin"],
                   "duree_h": e["duree_h"]} for e in evs[:20]]

    return {
        "date_heure": date.isoformat(),
        "source": etat.source,
        "nb_lignes": len(etat.lignes),
        "nb_postes": len(list(service.repo.reseau.postes)),
        "lignes_hors_service": hors_service,
        "nb_hors_service": len(hors_service),
        "postes_non_alimentes": postes_non_alim,
        "nb_postes_non_alimentes": len(postes_non_alim),
        "alertes": alertes_dict[:10],
        "nb_alertes": len(alertes_dict),
        "nb_critiques": sum(1 for a in alertes_dict if a.get("niveau") == "critique"),
        "pertes_simulees_n1": pertes[:10],
        "points_uniques_defaillance": spof,
        "secours": secours_data,
        "evenements_prevus": evenements,
        "consignations_en_cours": [e.to_dict() for e in consignations_core] if consignations_core else [],
    }


def generer_ask(entree: AskIn, service) -> AskResponse:
    if os.environ.get("COURANT_LLM_ACTIF", "").lower() != "true":
        raise ErreurApi("COURANT_LLM_INACTIF", "Le moteur LLM de Courant n'est pas activé "
                        "(COURANT_LLM_ACTIF=true côté backend).", 503)
    try:
        import anthropic
    except ImportError as exc:
        raise ErreurApi("COURANT_LLM_INDISPONIBLE", "Le paquet « anthropic » n'est pas installé "
                        "(uv add anthropic).", 503) from exc

    from ...core.models import Element, TypeElement
    consignations_core = [Element(TypeElement(c["type"]), c["id"]) for c in entree.consignations] \
        if entree.consignations else []
    contexte = construire_contexte_base(service, entree.datetime, consignations_core)

    client = anthropic.Anthropic()
    contenu = (f"Données du réseau (seule source des chiffres) :\n"
               f"{json.dumps(contexte, ensure_ascii=False, indent=2)}\n\n"
               f"Question de l'utilisateur :\n{json.dumps(entree.question, ensure_ascii=False)}")
    try:
        reponse = client.beta.messages.parse(
            model=MODELE,
            max_tokens=16000,
            output_config={"effort": "low"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=SYSTEME_ASK,
            messages=[{"role": "user", "content": contenu}],
            output_format=AskResponse,
        )
    except anthropic.AuthenticationError as exc:
        raise ErreurApi("COURANT_LLM_CLE", "Clé d'API du LLM absente ou invalide côté serveur.", 503) from exc
    except anthropic.RateLimitError as exc:
        raise ErreurApi("COURANT_LLM_QUOTA", "Trop de requêtes vers le LLM, réessayez plus tard.", 503) from exc
    except anthropic.APIStatusError as exc:
        raise ErreurApi("COURANT_LLM_ERREUR", f"Le LLM a répondu HTTP {exc.status_code}.", 502) from exc
    except anthropic.APIConnectionError as exc:
        raise ErreurApi("COURANT_LLM_INJOIGNABLE", "Le LLM est injoignable.", 502) from exc

    if reponse.stop_reason == "refusal" or reponse.parsed_output is None:
        raise ErreurApi("COURANT_LLM_REFUS", "Le LLM n'a pas produit de réponse exploitable.", 502,
                        {"stop_reason": reponse.stop_reason})
    return reponse.parsed_output
