"""Piezas compartidas entre la obtención y la evaluación. Hoja del módulo: no importa nada de riesgo.

Las capas puras (normalizar, compuertas, variables, scorecard) importan de aquí y nunca de `obtencion/`.
"""
from __future__ import annotations

import unicodedata
from typing import Any, Dict, List, Optional, Tuple

CONECTADA = "conectada"
VACIA = "vacia"
FALLIDA = "fallida"
ESTADOS = (CONECTADA, VACIA, FALLIDA)
FUENTES = ("DEC", "KYC", "ERP", "PK", "FA", "CR", "BA")
# BA = el banco de la pyme por Fintoc (0.5.0). Es opcional en el expediente: los armados antes no lo traen.
FUENTES_OPCIONALES = ("BA",)
UMBRAL_BENEFICIARIO_FINAL = 0.10  # UAF: socios con 10 % o más


class ExpedienteInvalido(ValueError):
    pass


class SinConsentimiento(ExpedienteInvalido):
    pass


def rut_base(rut: Any) -> str:
    """'77.123.456-7', '77123456', '077123456-7' -> '77123456' (sin DV, sin puntos ni ceros a la izquierda)."""
    t = str(rut or "").replace(".", "").replace(" ", "").upper()
    if "-" in t:
        t = t.split("-")[0]
    return t.lstrip("0")


def clave_documento(rut_emisor: Any, folio: Any, tipo: Any) -> Tuple[str, str, str]:
    """Llave para cruzar un documento tributario entre el SII y el ERP."""
    return rut_base(rut_emisor), str(folio or "").lstrip("0"), str(tipo or "")


def normalizar_nombre(nombre: str) -> str:
    sin_tildes = unicodedata.normalize("NFKD", nombre or "").encode("ascii", "ignore").decode()
    return " ".join(sin_tildes.upper().replace(".", " ").replace(",", " ").split())


def _pct(valor: Any) -> Optional[float]:
    """Fapro entrega porcentajes como '12.000' (doce por ciento) -> 0.12."""
    if valor is None or valor == "":
        return None
    try:
        return float(str(valor).replace(",", ".")) / 100
    except ValueError:
        return None


def personas_fapro(resp: Any, lista: str, sufijo: str) -> List[Dict[str, Any]]:
    """Socios (`Socios`, `socio`) o representantes (`representantes`, `representante`) desde la respuesta cruda de Fapro."""
    data = (resp or {}).get("data") if isinstance(resp, dict) else None
    out = []
    for p in (data or {}).get(lista) or []:
        out.append({
            "rut": f"{p.get('rut_' + sufijo)}-{p.get('dv_' + sufijo)}",
            "nombre": p.get("razon_social") or " ".join(filter(None, [
                p.get("nombres_" + sufijo), p.get("apellido_paterno_" + sufijo), p.get("apellido_materno_" + sufijo)])),
            "es_persona_juridica": bool(p.get("razon_social")),
            "pct_capital": _pct(p.get("porcentaje_capital")),
            "vigente": str(p.get("vigente")) == "1",
        })
    return out
