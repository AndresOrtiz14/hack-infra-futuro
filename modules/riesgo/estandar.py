"""Indicadores estándar de un analista de crédito y las 5 C, para el informe y la ficha del banco.

- `indicadores(vs_por_codigo, cfg)`: una fila por indicador de scorecards.json["estandar"]["indicadores"]:
  `{codigo, nombre, cinco_c, valor, unidad, umbral, lectura: sano|medio|alerta|sin_dato, fuente}`.
- `cinco_c(indicadores, cfg)`: `{c, cobertura: alta|media|baja, lectura: sano|medio|alerta|sin_dato,
  indicadores: [codigos], falta}` en el orden capacidad, carácter, capital, colateral, condiciones.

No suman al puntaje: los umbrales son rangos típicos de mercado (investigacion/variables-analista.md §2) y
sirven para explicar. Lectura de una C: la peor de sus indicadores con dato (criterio de comité: una alerta
basta para mirarla); sin ningún dato, `sin_dato`. Cobertura: fracción de sus indicadores con dato.
Función pura: no lee el reloj, la red ni el entorno.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

SANO, MEDIO, ALERTA, SIN_DATO = "sano", "medio", "alerta", "sin_dato"
ORDEN_LECTURA = {SANO: 0, MEDIO: 1, ALERTA: 2}


def _cfg(cfg: Dict[str, Any]) -> Dict[str, Any]:
    return cfg.get("estandar", cfg)


def leer(valor: Any, ind: Dict[str, Any]) -> str:
    """sano | medio | alerta | sin_dato según los umbrales del indicador (`alerta: null` = nunca alerta)."""
    if valor is None:
        return SIN_DATO
    if "categorias" in ind:
        cats = ind["categorias"]
        t = str(valor).lower()
        return SANO if t in cats.get(SANO, []) else (ALERTA if t in cats.get(ALERTA, []) else MEDIO)
    sano, alerta = ind.get("sano"), ind.get("alerta")
    if ind["sentido"] == "mayor":
        if valor >= sano:
            return SANO
        return ALERTA if alerta is not None and valor < alerta else MEDIO
    if valor <= sano:
        return SANO
    return ALERTA if alerta is not None and valor > alerta else MEDIO


def indicadores(vs_por_codigo: Dict[str, Dict[str, Any]], cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    out = []
    for ind in _cfg(cfg)["indicadores"]:
        v = vs_por_codigo.get(ind.get("desde", ind["codigo"]))
        valor = None if v is None else v["valor"]
        if valor is not None and "factor" in ind:
            valor = valor * ind["factor"]
        lectura = leer(valor, ind)
        motivo = None if v is None else v.get("motivo_sin_dato")
        if v is None:
            motivo = ind.get("sin_fuente", "no_calculada")
        # deuda con EBITDA <= 0 no tiene razón calculable, pero es la peor lectura posible
        if ind["codigo"] == "deuda_financiera_ebitda" and motivo == "ebitda_no_positivo":
            lectura = ALERTA
        out.append({"codigo": ind["codigo"], "nombre": ind["nombre"], "cinco_c": ind["cinco_c"],
                    "valor": round(valor, 4) if isinstance(valor, float) else valor, "unidad": ind["unidad"],
                    "umbral": ind["umbral"], "lectura": lectura, "motivo_sin_dato": motivo if valor is None else None,
                    "fuente": ind["fuente"]})
    return out


def _cobertura(fraccion: float, c: Dict[str, float]) -> str:
    return "alta" if fraccion >= c["alta"] else ("media" if fraccion >= c["media"] else "baja")


def cinco_c(inds: List[Dict[str, Any]], cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    c5 = _cfg(cfg)["cinco_c"]
    out = []
    for c in c5["orden"]:
        propios = [i for i in inds if i["cinco_c"] == c]
        con_dato = [i for i in propios if i["lectura"] != SIN_DATO]
        lectura: Optional[str] = max((i["lectura"] for i in con_dato), key=ORDEN_LECTURA.get) if con_dato else SIN_DATO
        out.append({"c": c,
                    "cobertura": _cobertura(len(con_dato) / len(propios) if propios else 0.0, c5["cobertura"]),
                    "lectura": lectura,
                    "conteo": {k: sum(1 for i in con_dato if i["lectura"] == k) for k in (SANO, MEDIO, ALERTA)},
                    "indicadores": [i["codigo"] for i in propios],
                    "falta": c5["falta"].get(c, "")})
    return out
