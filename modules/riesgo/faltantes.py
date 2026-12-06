"""Filas de la base de faltantes (MODELO.md §2): forma de una fila, castigo, prioridad y orden.
Los disparadores T1–T13 que las crean están en disparadores.py."""
from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional

DATO_FALTANTE, DUDA, CONFIRMACION = "dato_faltante", "duda", "confirmacion"
ALTA, MEDIA, BAJA = "alta", "media", "baja"
SIEMPRE = "siempre"  # severidad de T11 (MODELO.md §3): para prioridad y revisión cuenta como alta
PESO_SEVERIDAD = {ALTA: 3, SIEMPRE: 3, MEDIA: 2, BAJA: 1}
ESTADOS_FILA = ("abierta", "explicada", "contradicha", "sin_respuesta", "dato_aportado")
AREA_VARIAS = "varias"  # T12 con una fuente que alimenta varias áreas (Fapro)
# disparador: G1, G2, G3 (compuertas), "cobertura" (área sin dato) y, desde el paso 4, T1 a T13
DISPARADORES = ("G1", "G2", "G3", "cobertura") + tuple(f"T{i}" for i in range(1, 14))


def fila(id_: str, *, area: str, tipo: str, disparador: str, variable: Optional[str], severidad: str,
         pregunta_objetivo: str, fuente: str = "", valor: Any = None, referencia: str = "",
         impacto_puntos: Optional[float] = None, accionable: bool = True) -> Dict[str, Any]:
    """`variable` es un código de VARIABLES.md, o None cuando la fila es de un área completa."""
    assert disparador in DISPARADORES, disparador
    return {
        "id": id_, "area": area, "tipo": tipo, "disparador": disparador, "variable": variable,
        "evidencia": {"fuente": fuente, "valor": valor, "referencia": referencia},
        "severidad": severidad, "impacto_puntos": impacto_puntos,
        "pregunta_objetivo": pregunta_objetivo, "accionable": accionable, "estado": "abierta",
    }


def es_alta(f: Dict[str, Any]) -> bool:
    return f["severidad"] in (ALTA, SIEMPRE)


def castigo_base(f: Dict[str, Any], cfg: Dict[str, Any]) -> Optional[float]:
    """Puntos que la fila resta a su área. Dudas y confirmaciones castigan por severidad; un dato faltante ya baja
    la confianza del área y no se cobra dos veces. Excepción (0.5.0): una fuente esperada que no se conecta (T12)
    castiga `fuente_faltante` a su área, para que no mostrar una fuente no sea mejor que mostrarla con dudas."""
    if f["disparador"] == "T12" and f["area"] != AREA_VARIAS and "fuente_faltante" in cfg["castigos"]:
        return float(cfg["castigos"]["fuente_faltante"])
    if f["tipo"] == DATO_FALTANTE or f["area"] == AREA_VARIAS:
        return None
    return float(cfg["castigos"][ALTA if f["severidad"] == SIEMPRE else f["severidad"]])


def prioridad(f: Dict[str, Any], confianza_area: Optional[float]) -> float:
    """peso de severidad × |impacto_puntos| × (1 − confianza del área); sin impacto cuenta 1 y
    un área sin confianza conocida cuenta 0 (todo por averiguar)."""
    impacto = abs(f["impacto_puntos"]) if f.get("impacto_puntos") else 1.0
    return round(PESO_SEVERIDAD.get(f["severidad"], 1) * impacto * (1 - (confianza_area or 0.0)), 3)


def ordenar(filas: Iterable[Dict[str, Any]], areas: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Agrega `prioridad` a cada fila y las ordena de mayor a menor (empates: severidad, impacto, id)."""
    conf = {a["area"]: a["confianza"] for a in areas}
    out = []
    for f in filas:
        f["prioridad"] = prioridad(f, conf.get(f["area"]))
        out.append(f)
    return sorted(out, key=lambda f: (-f["prioridad"], -PESO_SEVERIDAD.get(f["severidad"], 1),
                                      -abs(f.get("impacto_puntos") or 0), f["id"]))
