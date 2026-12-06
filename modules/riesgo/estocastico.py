"""Variables como distribución (investigacion/distribuciones-estocasticas.md, prioridades 1 a 5).

- `dscr_montecarlo(...)`: Monte Carlo por bloques del flujo mensual (versión A de la propuesta, §2.6): remuestrea
  bloques circulares de meses consecutivos del flujo antes de la deuda y da P(DSCR < 1), P(DSCR < 1,25), p10, p50,
  p90 e IC 90 %, más el mismo cálculo con ventas −20 % y tasa +2 pp (estrés).
- `equilibrio_cuota(...)`: ventas mensuales necesarias para DSCR = 1 y = 1,25 (determinista).
- `cv_robusto(...)` y `bootstrap_cv_robusto(...)`: 1,4826 · MAD / mediana y su intervalo por bloques.
- `t1_bootstrap(...)`: cociente Payku / SII de los meses señalados por T1 con bootstrap de los días de Payku.

Determinismo: cada función crea su propio `random.Random(semilla)` (nunca el `random` global), así que el resultado
no depende del orden de las llamadas. Misma entrada y misma semilla, mismo resultado. Función pura: no lee el reloj,
la red ni el entorno. Solo biblioteca estándar.
"""
from __future__ import annotations

import math
import random
import statistics
from typing import Any, Dict, List, Optional, Sequence

# Se sobrescribe con scorecards.json["estocastico"]
DEFAULT: Dict[str, Any] = {
    "semilla": 20261206,
    "n_sim": 10000,
    "n_boot": 2000,
    "bloque_meses": 3,
    "horizonte_meses": 12,
    "nivel_ic": 0.90,
    "mad_escala": 1.4826,
    "umbrales_dscr": [1.0, 1.25],
    "min_obs": {"montecarlo": 12, "mediana_mad": 6, "dias_payku_mes": 5},
}


def config(cfg: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    c = dict(DEFAULT, **(cfg or {}))
    c["min_obs"] = dict(DEFAULT["min_obs"], **((cfg or {}).get("min_obs") or {}))
    return c


def clave(umbral: float) -> str:
    """1.0 -> 'bajo_1', 1.25 -> 'bajo_1_25', 1.2 -> 'bajo_1_2'."""
    return "bajo_" + f"{umbral:g}".replace(".", "_")


def cuantil(ordenados: Sequence[float], p: float) -> float:
    """Cuantil con interpolación lineal sobre una lista ya ordenada (h = (n − 1)·p)."""
    h = (len(ordenados) - 1) * p
    i = int(math.floor(h))
    j = min(i + 1, len(ordenados) - 1)
    return ordenados[i] + (ordenados[j] - ordenados[i]) * (h - i)


def mad(xs: Sequence[float]) -> float:
    m = statistics.median(xs)
    return statistics.median([abs(x - m) for x in xs])


def cv_robusto(xs: Sequence[float], escala: float = DEFAULT["mad_escala"]) -> Optional[float]:
    """escala · MAD / mediana; None si la mediana no es positiva."""
    m = statistics.median(xs)
    return escala * mad(xs) / m if m > 0 else None


def _indices_bloques(n: int, bloque: int, largo: int, rng: random.Random) -> List[int]:
    """Bootstrap circular por bloques (Politis y Romano, 1992): inicios al azar, `bloque` meses seguidos."""
    out: List[int] = []
    while len(out) < largo:
        s = rng.randrange(n)
        out.extend((s + j) % n for j in range(bloque))
    return out[:largo]


def _resumen(valores: List[float], nivel: float) -> Dict[str, Any]:
    s = sorted(valores)
    a = (1 - nivel) / 2
    return {"p10": round(cuantil(s, 0.10), 4), "p50": round(cuantil(s, 0.50), 4), "p90": round(cuantil(s, 0.90), 4),
            "ic90": [round(cuantil(s, a), 4), round(cuantil(s, 1 - a), 4)]}


def _prob(valores: List[float], umbrales: Sequence[float]) -> Dict[str, float]:
    n = len(valores)
    return {clave(u): round(sum(1 for v in valores if v < u) / n, 4) for u in umbrales}


def dscr_montecarlo(flujo_antes: List[float], cuota_total: float, cfg: Dict[str, Any], *,
                    ventas: Optional[List[float]] = None, margen: Optional[float] = None,
                    cuota_total_estresada: Optional[float] = None, caida_ventas: float = 0.0,
                    alza_tasa_anual: float = 0.0, umbrales_estres: Sequence[float] = ()) -> Dict[str, Any]:
    """Distribución del DSCR del primer año: en cada escenario se arman `horizonte_meses` meses con bloques del flujo
    real y DSCR = media del flujo antes de la deuda / (cuota nueva + cuotas vigentes). El estrés usa los mismos meses:
    flujo − caída × ventas del mes × margen, sobre la cuota con la tasa más alta (como el DSCR estresado puntual)."""
    c = config(cfg)
    n, L, H, B = len(flujo_antes), int(c["bloque_meses"]), int(c["horizonte_meses"]), int(c["n_sim"])
    rng = random.Random(c["semilla"])
    con_estres = ventas is not None and margen is not None and bool(cuota_total_estresada)
    flujo_e = [f - caida_ventas * v * margen for f, v in zip(flujo_antes, ventas)] if con_estres else None
    base, est = [], []
    for _ in range(B):
        idx = _indices_bloques(n, L, H, rng)
        base.append(sum(flujo_antes[i] for i in idx) / H / cuota_total)
        if con_estres:
            est.append(sum(flujo_e[i] for i in idx) / H / cuota_total_estresada)
    umbrales = list(c["umbrales_dscr"])
    out: Dict[str, Any] = {
        "metodo": "montecarlo_bloques", "granularidad": "mes", "n_obs": n, "bloque_meses": L, "horizonte_meses": H,
        "n_simulaciones": B, "semilla": c["semilla"], "nivel_ic": c["nivel_ic"],
        **_resumen(base, c["nivel_ic"]), "prob": _prob(base, umbrales),
        "estres": None, "suficiente": True,
        "nota": "bootstrap circular por bloques del flujo mensual del ERP (sin supuesto de distribución); con 12 "
                "meses el intervalo es orientativo",
    }
    if con_estres:
        u_e = sorted(set(umbrales) | set(umbrales_estres))
        out["estres"] = {"caida_ventas": caida_ventas, "alza_tasa_anual": alza_tasa_anual,
                         **_resumen(est, c["nivel_ic"]), "prob": _prob(est, u_e)}
    return out


def equilibrio_cuota(flujo_antes_mes: float, ventas_media: float, ventas_mediana: float, margen: float,
                     cuota_total: float, umbrales: Sequence[float] = (1.0, 1.25)) -> Optional[Dict[str, Any]]:
    """Ventas mensuales con las que DSCR = k: cada peso de venta extra deja `margen` de flujo (los costos fijos
    quedan, como en el estrés). V_k = V_media + (k · cuota_total − flujo_antes) / margen. La brecha se mide contra la
    mediana de ventas (positiva = falta vender; negativa = holgura). None si el margen no es positivo."""
    if margen is None or margen <= 0 or not cuota_total or not ventas_mediana:
        return None
    ventas = {clave(k).replace("bajo_", "dscr_"): ventas_media + (k * cuota_total - flujo_antes_mes) / margen
              for k in umbrales}
    return {"ventas_necesarias": {k: round(v) for k, v in ventas.items()},
            "ventas_mediana": round(ventas_mediana), "ventas_media": round(ventas_media),
            "brecha_vs_mediana": {k: round(v / ventas_mediana - 1, 4) for k, v in ventas.items()},
            "margen_contribucion": round(margen, 4), "cuota_total": round(cuota_total)}


def bootstrap_cv_robusto(xs: List[float], cfg: Dict[str, Any]) -> Dict[str, Any]:
    c = config(cfg)
    n, L, B = len(xs), int(c["bloque_meses"]), int(c["n_boot"])
    rng = random.Random(c["semilla"])
    vals = []
    for _ in range(B):
        v = cv_robusto([xs[i] for i in _indices_bloques(n, L, n, rng)], c["mad_escala"])
        if v is not None:
            vals.append(v)
    return {"metodo": "bootstrap_bloques", "granularidad": "mes", "n_obs": n, "bloque_meses": L,
            "n_simulaciones": B, "semilla": c["semilla"], "nivel_ic": c["nivel_ic"],
            **_resumen(vals, c["nivel_ic"]), "suficiente": True}


def t1_bootstrap(dias_por_mes: Dict[str, List[int]], declarado_por_mes: Dict[str, float], meses: List[str],
                 umbrales: Sequence[float], cfg: Dict[str, Any], iva: float = 0.19) -> Optional[Dict[str, Any]]:
    """Cociente (Payku / (1 + IVA)) / SII de los `meses` juntos, remuestreando con reposición los días con cobros de
    cada mes (se conserva la cantidad de días de cada mes). Da el intervalo y P(cociente > umbral) para cada umbral.
    None si algún mes tiene menos días que `min_obs.dias_payku_mes` o no hay declarado."""
    c = config(cfg)
    declarado = sum(declarado_por_mes.get(m) or 0 for m in meses)
    if not declarado or any(len(dias_por_mes.get(m) or []) < c["min_obs"]["dias_payku_mes"] for m in meses):
        return None
    rng = random.Random(c["semilla"])
    B = int(c["n_boot"])
    grupos = [dias_por_mes[m] for m in meses]
    vals = [sum(sum(rng.choices(g, k=len(g))) for g in grupos) / (1 + iva) / declarado for _ in range(B)]
    punto = sum(sum(g) for g in grupos) / (1 + iva) / declarado
    r = _resumen(vals, c["nivel_ic"])
    return {"metodo": "bootstrap_dias_payku", "granularidad": "dia", "n_obs": sum(len(g) for g in grupos),
            "meses": list(meses), "n_simulaciones": B, "semilla": c["semilla"], "nivel_ic": c["nivel_ic"],
            "punto": round(punto, 4), "ic90": r["ic90"], "p50": r["p50"],
            "prob": {"sobre_" + f"{u:g}".replace(".", "_"): round(sum(1 for v in vals if v > u) / B, 4)
                     for u in umbrales}}
