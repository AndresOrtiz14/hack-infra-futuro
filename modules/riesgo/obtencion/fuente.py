"""Forma común del resultado de cada fuente dentro del expediente."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional

from ..comun import CONECTADA, ESTADOS, FALLIDA, VACIA  # noqa: F401 (se re-exportan)


def ahora_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def resultado(estado: str, crudo: Optional[Dict[str, Any]] = None, *, motivo: Optional[str] = None,
              desde: Optional[str] = None, hasta: Optional[str] = None,
              partes: Optional[Dict[str, str]] = None, mock: bool = False) -> Dict[str, Any]:
    """Una fuente del expediente. `partes` dice el estado de cada parte cuando difieren
    (por ejemplo, Fapro conectada pero con socios vacíos)."""
    assert estado in ESTADOS, estado
    return {
        "estado": estado,
        "motivo": motivo,
        "obtenido_en": ahora_iso(),
        "periodo": {"desde": desde, "hasta": hasta},
        "partes": partes or {},
        "mock": mock,
        "crudo": crudo or {},
    }


def fallida(motivo: str, crudo: Optional[Dict[str, Any]] = None, **kw: Any) -> Dict[str, Any]:
    return resultado(FALLIDA, crudo, motivo=motivo, **kw)
