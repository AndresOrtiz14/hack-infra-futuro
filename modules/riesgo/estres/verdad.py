"""La verdad de la sección de precisión: qué tan probable es que la pyme no pague el crédito nuevo en 12 meses.

Dos verdades (decisión de Marco):
1. **Estructural** (principal): simula la caja de la pyme 12 meses hacia adelante, mes a mes, con la misma
   identidad contable con que `base.generar_pyme` escribió sus datos (`partidas_mes`). No paga si la caja queda bajo
   0 dos meses seguidos, o por el riesgo de conducta (una tabla publicada abajo). Es un supuesto nuestro: mide
   coherencia con una economía razonable, no el mundo real.
2. **Logística actual** (`pruebas/riesgo/generar_poblacion.prob_no_pago`): con ella se calibró la 0.5.1 y se midió
   V6, así que va marcada "dentro de muestra" y solo para comparar.

El modelo nunca ve nada de esto: ni `futuro`, ni `conducta`, ni la deuda oculta, salvo lo que deja huella en sus fuentes.
"""
from __future__ import annotations

import math
import os
import random
import sys
from typing import Any, Dict, List, Optional, Sequence, Tuple

AQUI = os.path.dirname(os.path.abspath(__file__))

N_CAMINOS = 2000
HORIZONTE = 12
SEMILLA = 20261206
PHI = 0.5                      # persistencia de los shocks de ventas (AR(1))
GRADOS_T = 5                   # colas gruesas: t de Student con 5 grados de libertad, escalada a varianza 1
IVA = 0.19
PPM = 0.015                    # pago provisional mensual sobre lo declarado
COMISION_PAYKU = 0.029
TASA_FACTORING = 0.02          # costo mensual de lo cedido
TASA_CREDITO = 0.02            # mensual, la misma referencia del modelo (variables.TASA_MENSUAL_REFERENCIA)

# Riesgo de conducta: probabilidad mensual de no pagar aunque haya caja (tabla publicada, supuesto nuestro).
CONDUCTA = {
    "base_mensual": 0.0015,                    # ≈ 1,8 % al año para una pyme sin señales
    "perfil": {"impecable": 0.4, "normal": 1.0, "mala": 2.5, "fraudulenta": 6.0},
    "prob_atraso": 2.0,                        # × (1 + 2 · fracción de facturas pagadas con atraso)
    "socio_sancionado": 2.0,
    "sentencia": 1.3,                          # por cada una, máximo × 2
    "subdeclara": 1.6,                         # declara al SII menos del 90 % de lo que vende
    "tgr_sin_convenio": 1.4,
    "convenio_tgr_atrasado": 1.5,
    "omite_compras": 1.3,
    "payku_no_llega": 1.5,                     # desvía cobros a otra cuenta
    "tope_mensual": 0.08,
}


# ---------- identidad contable compartida con el generador ----------

def partidas_mes(e: Dict[str, Any], ventas: float, ventas_credito_cobradas: float, declarado: float) -> Dict[str, float]:
    """Entradas y salidas de caja de un mes, antes del servicio de la deuda. Montos en CLP, positivos.

    `ventas`: venta neta real del mes; `ventas_credito_cobradas`: la parte con factura que se cobra este mes (neta,
    ya con el desfase de `dias_cobro`); `declarado`: lo declarado al SII este mes (neto). El generador escribe estas
    mismas partidas en el ERP y el banco; la verdad las suma. Así no pueden divergir."""
    sf = e["share_factura"]
    pk = e["pk_share"]
    contado = (1 - sf) * ventas * (1 + IVA)
    cobranza = ventas_credito_cobradas * (1 + IVA)
    pk_bruto = min(pk * ventas * (1 + IVA), contado + cobranza)
    compras = e["compras"] * ventas
    impuestos = IVA * max(0.0, declarado - compras) + PPM * declarado
    cedido_mes = e["cedido"] * declarado * (1 + IVA)
    return {
        "contado": contado,
        "cobranza": cobranza,
        "compras": compras * (1 + IVA),
        "gastos_variables": e["gastos"] * ventas,
        "gastos_fijos": e["gastos_fijos"],
        "impuestos": impuestos,
        "comision_payku": COMISION_PAYKU * pk_bruto,
        "comision_factoring": TASA_FACTORING * cedido_mes,
        "desvio": e["payku_no_llega"] * pk_bruto * (1 - COMISION_PAYKU),
        "convenio_tgr": float(e.get("convenio_tgr_cuota") or 0.0),
        "pk_bruto": pk_bruto,
    }


def flujo_de(p: Dict[str, float]) -> float:
    """Flujo antes de deuda de unas partidas."""
    return (p["contado"] + p["cobranza"] - p["compras"] - p["gastos_variables"] - p["gastos_fijos"] - p["impuestos"]
            - p["comision_payku"] - p["comision_factoring"] - p["desvio"] - p.get("convenio_tgr", 0.0))


def cuota_francesa(monto: float, plazo: int, tasa: float = TASA_CREDITO) -> float:
    if not monto or not plazo or plazo <= 0:
        return 0.0
    return monto * tasa / (1 - (1 + tasa) ** -plazo)


# ---------- shocks comunes (misma semilla para todos los sets) ----------

_SHOCKS: Optional[List[List[float]]] = None


def _shocks() -> List[List[float]]:
    global _SHOCKS
    if _SHOCKS is None:
        rnd = random.Random(SEMILLA)
        escala = math.sqrt((GRADOS_T - 2) / GRADOS_T)
        caminos = []
        for _ in range(N_CAMINOS):
            fila = []
            for _ in range(HORIZONTE):
                chi2 = rnd.gammavariate(GRADOS_T / 2, 2.0)
                fila.append(rnd.gauss(0, 1) / math.sqrt(chi2 / GRADOS_T) * escala)
            caminos.append(fila)
        _SHOCKS = caminos
    return _SHOCKS


# ---------- verdad estructural ----------

def hazard_conducta(e: Dict[str, Any]) -> Tuple[float, Dict[str, float]]:
    c = e.get("conducta") or {}
    f: Dict[str, float] = {"perfil": CONDUCTA["perfil"].get(c.get("perfil", "normal"), 1.0)}
    f["prob_atraso"] = 1 + CONDUCTA["prob_atraso"] * float(c.get("prob_atraso") or 0)
    if c.get("socio_sancionado"):
        f["socio_sancionado"] = CONDUCTA["socio_sancionado"]
    if c.get("sentencias"):
        f["sentencias"] = min(2.0, CONDUCTA["sentencia"] ** int(c["sentencias"]))
    if c.get("subdeclara"):
        f["subdeclara"] = CONDUCTA["subdeclara"]
    if c.get("tgr_sin_convenio"):
        f["tgr_sin_convenio"] = CONDUCTA["tgr_sin_convenio"]
    if c.get("convenio_tgr_atrasado"):
        f["convenio_tgr_atrasado"] = CONDUCTA["convenio_tgr_atrasado"]
    if c.get("omite_compras"):
        f["omite_compras"] = CONDUCTA["omite_compras"]
    if c.get("payku_no_llega"):
        f["payku_no_llega"] = CONDUCTA["payku_no_llega"]
    h = CONDUCTA["base_mensual"]
    for x in f.values():
        h *= x
    return min(CONDUCTA["tope_mensual"], h), f


def _mes_del_ano(indice_futuro: int) -> int:
    """t = 1 es diciembre de 2026 (el corte es el 6 de diciembre)."""
    return (11 + indice_futuro - 1) % 12 + 1


def servicio_futuro(e: Dict[str, Any]) -> Dict[str, float]:
    s = e["servicio"]
    cr = e["credito"]
    real = s["real"]
    if cr.get("destino") == "refinanciar":
        real = max(0.0, real - s["declarado"])  # el crédito nuevo paga la deuda declarada
    return {"vigente": real, "nueva": cr["cuota"], "total": real + cr["cuota"]}


def estructural(e: Dict[str, Any], conducta_mult: float = 1.0, detalle: bool = False) -> Dict[str, Any]:
    """Probabilidad de no pagar en 12 meses y DSCR real esperado. Determinista: shocks comunes."""
    fut = e.get("futuro") or {}
    tf = fut.get("tendencia", e["tendencia"] * 0.5)
    vol = float(fut.get("volatilidad", 1.0))
    rec = fut.get("recesion") or None
    pc = fut.get("pierde_cliente") or None
    nivel_factor = float(fut.get("nivel_factor", 1.0))
    eventos = {}
    for ev in fut.get("eventos") or []:      # entradas (+) y salidas (−) únicas que ya se saben: {mes: 1..12, monto}
        eventos[int(ev["mes"])] = eventos.get(int(ev["mes"]), 0.0) + float(ev["monto"])
    sigma = e["ruido"] * vol
    est = e["estacional"]
    nivel0 = e["nivel_final"]
    lag = int(e["lag_cobro"])
    hist = [e["ventas_reales"][m] for m in e["meses"]]
    fact_dec = e["declarado_factor_futuro"]
    top1 = (e["clientes"] or [0])[0]
    serv = servicio_futuro(e)
    caja0 = e["caja_inicial"]

    def ventas_det(t: int) -> float:
        v = nivel0 * nivel_factor * (1 + tf) ** (t / 12) * est[_mes_del_ano(t) - 1]
        if rec and rec["inicio"] <= t < rec["inicio"] + rec["meses"]:
            v *= 1 - rec["caida"]
        if pc and t >= pc["mes"]:
            v *= 1 - e["share_factura"] * top1 * pc.get("fraccion", 1.0)
        return v

    det = [ventas_det(t) for t in range(1, HORIZONTE + 1)]
    # DSCR real esperado (sin shocks): flujo medio antes de deuda / servicio total
    flujos_det = []
    for t in range(1, HORIZONTE + 1):
        v = det[t - 1]
        previa = det[t - 1 - lag] if t - 1 - lag >= 0 else (hist[t - 1 - lag] if hist and -len(hist) <= t - 1 - lag else v)
        p = partidas_mes(e, v, e["share_factura"] * previa, v * fact_dec)
        flujos_det.append(flujo_de(p))
    flujo_medio = (sum(flujos_det) + sum(eventos.values())) / HORIZONTE
    dscr_real = flujo_medio / serv["total"] if serv["total"] > 0 else None

    h, factores = hazard_conducta(e)
    h = min(CONDUCTA["tope_mensual"], h * conducta_mult)
    caidas = 0
    meses_caida: List[int] = []
    for z in _shocks():
        eps = 0.0
        caja = caja0
        neg_previo = False
        ventas_camino: List[float] = []
        cayo = 0
        for t in range(1, HORIZONTE + 1):
            eps = PHI * eps + sigma * z[t - 1] * math.sqrt(1 - PHI ** 2)
            v = det[t - 1] * math.exp(eps - 0.5 * sigma ** 2)
            ventas_camino.append(v)
            j = t - 1 - lag
            previa = ventas_camino[j] if j >= 0 else (hist[j] if hist and -len(hist) <= j else v)
            p = partidas_mes(e, v, e["share_factura"] * previa, v * fact_dec)
            caja += flujo_de(p) - serv["total"] + eventos.get(t, 0.0)
            neg = caja < 0
            if neg and neg_previo:
                cayo = t
                break
            neg_previo = neg
        if cayo:
            caidas += 1
            meses_caida.append(cayo)
    p_caja = caidas / N_CAMINOS
    p_conducta = 1 - (1 - h) ** HORIZONTE
    prob = p_caja + (1 - p_caja) * p_conducta
    out = {"prob_no_pago": round(prob, 4), "prob_caja": round(p_caja, 4), "prob_conducta": round(p_conducta, 4),
           "dscr_real": None if dscr_real is None else round(dscr_real, 4),
           "flujo_medio_futuro": round(flujo_medio), "servicio_total": round(serv["total"]),
           "hazard_mensual": round(h, 5), "conducta_mult": conducta_mult}
    if detalle:
        out["factores_conducta"] = factores
        out["mes_caida_mediano"] = sorted(meses_caida)[len(meses_caida) // 2] if meses_caida else None
    return out


def sorteo_no_pago(prob: float, clave: str) -> bool:
    """Etiqueta dura reproducible (para mirar casos); las métricas usan la probabilidad."""
    return random.Random(f"no_pago:{clave}").random() < prob


# ---------- verdad logística actual (dentro de muestra) ----------

_GP = None


def _generar_poblacion():
    global _GP
    if _GP is None:
        ruta = os.path.abspath(os.path.join(AQUI, "..", "..", "..", "pruebas", "riesgo"))
        if ruta not in sys.path:
            sys.path.append(ruta)
        import generar_poblacion as gp  # noqa: E402
        _GP = gp
    return _GP


def logistica(e: Dict[str, Any], perillas: Dict[str, Any]) -> Dict[str, Any]:
    """`generar_poblacion.prob_no_pago` con la economía real del set (dentro de muestra: así se calibró la 0.5.1)."""
    gp = _generar_poblacion()
    ventas = sum(e["ventas_reales"][m] for m in e["meses"][-12:]) / max(1, len(e["meses"][-12:]))
    c = e["conducta"]
    p = {
        "ventas": ventas,
        "costo": min(0.97, e["compras"] + 0.03),
        "gastos": e["gastos"] + (e["gastos_fijos"] / ventas if ventas else 0),
        "cuota": e["servicio"]["real"],
        "monto": e["credito"]["monto"], "plazo": e["credito"]["plazo"],
        "tendencia": e["tendencia"], "caida_trimestre": e["caida_trimestre"], "ruido": e["ruido"],
        "prob_atraso": c.get("prob_atraso") or 0.0,
        "tgr_deuda": perillas.get("tgr_deuda") or 0,
        "cedido": e["cedido"],
        "subdeclara": bool(c.get("subdeclara")),
        "erp_omite_compras": bool(c.get("omite_compras")),
        "n_meses": len(e["meses"]),
        "socio_sancionado": bool(c.get("socio_sancionado")),
        "clientes": tuple(e["clientes"]) if e["clientes"] else None,
        "saldo_banco": e["caja_inicial"],
    }
    prob, dscr = gp.prob_no_pago(p)
    return {"prob_no_pago": round(prob, 4), "dscr_logistica": round(dscr, 3), "dentro_de_muestra": True}


# ---------- métricas ----------

def auc_esperado(puntajes_riesgo: Sequence[float], probs: Sequence[float]) -> Optional[float]:
    """AUC con etiquetas blandas: P(riesgo_i > riesgo_j) ponderado por p_i (1 − p_j). Empates valen 0,5.
    `puntajes_riesgo`: más alto = más riesgoso (usar −global o la PD)."""
    pares = list(zip(puntajes_riesgo, probs))
    num = den = 0.0
    for i, (ri, pi) in enumerate(pares):
        for j, (rj, pj) in enumerate(pares):
            if i == j:
                continue
            w = pi * (1 - pj)
            if w == 0:
                continue
            den += w
            num += w * (1.0 if ri > rj else 0.5 if ri == rj else 0.0)
    return num / den if den else None


def _rangos(xs: Sequence[float]) -> List[float]:
    orden = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(orden):
        j = i
        while j + 1 < len(orden) and xs[orden[j + 1]] == xs[orden[i]]:
            j += 1
        for k in range(i, j + 1):
            r[orden[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def spearman(xs: Sequence[float], ys: Sequence[float]) -> Optional[float]:
    if len(xs) < 3:
        return None
    rx, ry = _rangos(xs), _rangos(ys)
    mx, my = sum(rx) / len(rx), sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return num / den if den else None


def bootstrap(fn, filas: Sequence[Any], n: int = 500, semilla: int = 7, nivel: float = 0.90) -> Optional[Tuple[float, float]]:
    """Intervalo percentil de `fn(muestra)` remuestreando filas."""
    if len(filas) < 5:
        return None
    rnd = random.Random(semilla)
    vals = []
    for _ in range(n):
        m = [filas[rnd.randrange(len(filas))] for _ in filas]
        v = fn(m)
        if v is not None:
            vals.append(v)
    if not vals:
        return None
    vals.sort()
    a = (1 - nivel) / 2
    return vals[int(a * len(vals))], vals[min(len(vals) - 1, int((1 - a) * len(vals)))]
