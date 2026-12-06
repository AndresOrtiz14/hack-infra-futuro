"""Capa 4 de ARQUITECTURA.md §2.3: un scorecard por área, con confianza. Configuración en scorecards.json.

- Puntaje del área = 100 × Σ puntos obtenidos / Σ puntos máximos, solo sobre variables con dato.
- Cobertura = Σ peso con dato / Σ peso total. Calidad = promedio ponderado de la calidad de las variables con dato.
- Confianza = cobertura × calidad. Si la cobertura es menor que la mínima, el área queda "sin_dato".
- 0.5.0: `cobertura_castiga` = 1 − Σ peso de las variables que faltan por algo de la pyme (`falta_castiga`) / Σ peso.
  La usa calificacion.primera para bajar el global; el puntaje del área no cambia.
"""
from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional, Tuple

RUTA_CONFIG = os.path.join(os.path.dirname(__file__), "scorecards.json")
PUNTOS_MAX = 10


def cargar_config(ruta: str = RUTA_CONFIG) -> Dict[str, Any]:
    with open(ruta) as f:
        return json.load(f)


def tramo(valor: float, tramos: List[Dict[str, Any]]) -> Tuple[int, int]:
    """Devuelve (índice del tramo, puntos)."""
    for i, t in enumerate(tramos):
        if "hasta" not in t or valor <= t["hasta"]:
            return i, t["puntos"]
    return len(tramos) - 1, tramos[-1]["puntos"]


def mejora_posible(i: int, tramos: List[Dict[str, Any]], peso: float) -> Optional[Dict[str, Any]]:
    """El tramo vecino que da más puntos y hacia dónde mover el valor para llegar ("qué pulir").
    Sirve tanto si conviene subir el valor (ventas) como bajarlo (días de cobro)."""
    pts = tramos[i]["puntos"]
    if i + 1 < len(tramos) and tramos[i + 1]["puntos"] > pts:
        return {"hacia": "subir", "limite": tramos[i].get("hasta"), "puntos": tramos[i + 1]["puntos"] * peso}
    if i > 0 and tramos[i - 1]["puntos"] > pts:
        return {"hacia": "bajar", "limite": tramos[i - 1].get("hasta"), "puntos": tramos[i - 1]["puntos"] * peso}
    return None


def puntuar_area(area: str, cfg_area: Dict[str, Any], variables: Dict[str, Dict[str, Any]],
                 cfg: Dict[str, Any]) -> Dict[str, Any]:
    peso_total = sum(v["peso"] for v in cfg_area["variables"].values())
    obtenidos = maximos = peso_con_dato = calidad_pond = peso_castiga = 0.0
    aportes, sin_dato_vars = [], []
    for codigo, cv in cfg_area["variables"].items():
        v = variables.get(codigo)
        if v is None or v["valor"] is None:
            castiga = bool(v and v.get("falta_castiga"))
            peso_castiga += cv["peso"] if castiga else 0
            sin_dato_vars.append({"codigo": codigo, "motivo": v["motivo_sin_dato"] if v else "no_calculada",
                              "peso": cv["peso"], "castiga": castiga})
            continue
        try:
            x = float(v["valor"])  # 0.5.3: un número como texto ("2") se puntúa; un texto que no es número, no
            ok = x == x and x not in (float("inf"), float("-inf")) and not isinstance(v["valor"], bool)
        except (TypeError, ValueError):
            ok = False
        if not ok:
            sin_dato_vars.append({"codigo": codigo, "motivo": "valor_no_numerico", "peso": cv["peso"], "castiga": False})
            continue
        i, pts = tramo(x, cv["tramos"])
        obtenidos += pts * cv["peso"]
        maximos += PUNTOS_MAX * cv["peso"]
        peso_con_dato += cv["peso"]
        calidad_pond += cfg["calidad"][v["calidad"]] * cv["peso"]
        aportes.append({
            "codigo": codigo, "valor": v["valor"], "calidad": v["calidad"], "indice_tramo": i,
            "puntos": pts * cv["peso"], "puntos_max": PUNTOS_MAX * cv["peso"],
            "mejora_posible": mejora_posible(i, cv["tramos"], cv["peso"]),
        })
    cobertura = peso_con_dato / peso_total if peso_total else 0.0
    calidad = calidad_pond / peso_con_dato if peso_con_dato else 0.0
    sin_dato = cobertura < cfg["cobertura_minima"]
    return {
        "area": area,
        "peso_global": cfg_area["peso_global"],
        "puntaje": None if sin_dato else round(100 * obtenidos / maximos, 1),
        "sin_dato": sin_dato,
        "cobertura": round(cobertura, 3),
        "calidad": round(calidad, 3),
        "confianza": 0.0 if sin_dato else round(cobertura * calidad, 3),
        "cobertura_castiga": round(1 - peso_castiga / peso_total, 3) if peso_total else 1.0,
        "aportes": sorted(aportes, key=lambda a: a["puntos"] - a["puntos_max"]),
        "variables_sin_dato": sin_dato_vars,
    }


def puntuar(variables: List[Dict[str, Any]], cfg: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    cfg = cfg or cargar_config()
    por_codigo = {v["codigo"]: v for v in variables}
    return [puntuar_area(area, ca, por_codigo, cfg) for area, ca in cfg["areas"].items()]
