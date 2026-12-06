"""Paso 6 de MODELO.md: castigo de las dudas por área y primera calificación (global, PD, tramo, semáforo).

- Global = Σ(peso × puntaje_ajustado × confianza) / Σ(peso × confianza), solo áreas con dato.
- 0.5.0: lo que falta por algo de la pyme baja el global. Con c = Σ(peso × cobertura_castiga) / Σ peso (todas las
  áreas), global = min(global_con_datos, c × global_con_datos + (1 − c) × piso). Sin faltas, c = 1 y no cambia.
- 0.5.2, topes: reglas de analista que el promedio no puede compensar. Si la pyme no cubre la cuota
  (P(DSCR < 1) > `prob_max`, o DSCR puntual < 1 sin distribución), el global queda bajo el tramo medio; sin flujo
  de caja (ni ERP ni banco) la capacidad no se puede verificar y queda igual; si sus ventas caen (T4), no llega al
  tramo bajo. Los topes miran datos, no dudas: explicar en la entrevista no los quita.
- 0.5.3 (estrés de V6 con 500 sets): el tope no_cubre_cuota no se aplica si la caja cubre el déficit durante todo
  el plazo y aún le quedan `holgura_meses` de egresos (`caja_holgura_meses` de cobertura_cuota) y su máximo es global_max × DSCR (con piso), para conservar el
  orden por capacidad de pago bajo el tope.
- PD logística anclada: en el centro del tramo medio vale `pd_ancla` (4,91 %, CMF B-1); más global, menos PD.
- Semáforo: rojo si falla una compuerta o el tramo es alto; verde si el tramo es bajo o medio y no hay
  filas abiertas en la base de faltantes; amarillo en otro caso.
- Referencias de la CMF (`cmf`, cap. B-1) y pérdida esperada (`perdida_esperada`, EL = PD × LGD × EAD): no cambian
  el global ni la PD; traducen la PD al lenguaje del banco. La LGD es una referencia (Basilea), no un dato.
Parámetros en scorecards.json["calificacion"] y ["cmf_b1"]. Función pura.
"""
from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

BAJO, MEDIO, ALTO = "bajo", "medio", "alto"
VERDE, AMARILLO, ROJO = "verde", "amarillo", "rojo"


def ajustar_areas(areas: List[Dict[str, Any]], faltantes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Agrega `puntaje_ajustado` = puntaje + Σ impacto_puntos de las filas del área (mínimo 0) y `castigo`.
    `puntaje` queda sin castigo. Un área sin dato queda con puntaje_ajustado None."""
    out = []
    for a in areas:
        castigo = sum(f.get("impacto_puntos") or 0 for f in faltantes if f["area"] == a["area"])
        aj = None if a["puntaje"] is None else round(max(0.0, a["puntaje"] + castigo), 1)
        out.append(dict(a, puntaje_ajustado=aj, castigo=round(-castigo, 1)))
    return out


def tramo(global_: float, cfg: Dict[str, Any]) -> str:
    t = cfg["tramos"]
    return BAJO if global_ >= t["bajo"] else (MEDIO if global_ >= t["medio"] else ALTO)


def centro_medio(cfg: Dict[str, Any]) -> float:
    return (cfg["tramos"]["bajo"] + cfg["tramos"]["medio"]) / 2


def pd(global_: float, cfg: Dict[str, Any]) -> float:
    """pd = 1 / (1 + exp(ln(1/ancla − 1) + b·(global − centro_medio))), con b > 0."""
    b, ancla = cfg["pendiente"], cfg["pd_ancla"]
    z = math.log(1 / ancla - 1) + b * (global_ - centro_medio(cfg))
    return 1 / (1 + math.exp(z))


def topes(vs_por_codigo: Dict[str, Dict[str, Any]], activos: List[str], cfg: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Los topes de scorecards.json["calificacion"]["topes"] que se cumplen: `[{id, global_max, motivo}]`.
    `activos`: ids de los disparadores activos (T1…T13)."""
    c = cfg.get("calificacion", cfg)
    out = []
    for t in c.get("topes") or []:
        if "disparador" in t or "sin_dato" in t:
            si = t["disparador"] in activos if "disparador" in t else \
                (vs_por_codigo.get(t["sin_dato"]) or {}).get("valor") is None
            if si:
                out.append({"id": t["id"], "global_max": t["global_max"], "motivo": t["motivo"]})
            continue
        v = vs_por_codigo.get(t["variable"]) or {}
        dist = v.get("distribucion") or {}
        p = (dist.get("prob") or {}).get(t["prob"]) if dist else None
        if p is not None:
            si, dato = p > t["prob_max"], f"P = {100 * p:.0f} %"
        elif v.get("valor") is not None:
            si, dato = v["valor"] < t["valor_min"], f"valor puntual {v['valor']:.2f}, sin distribución"
        else:
            si = False
        sc = t.get("salvo_caja")
        if si and sc and (v.get("caja_holgura_meses") or -1) >= sc.get("holgura_meses", 3):
            continue  # 0.5.3: la caja paga el déficit de todo el plazo y aún le quedan meses de egresos
        if si:
            g_max = t["global_max"]
            if t.get("proporcional") and v.get("valor") is not None:
                # 0.5.3: bajo el tope se conserva el orden por capacidad de pago (antes todo empataba en 49,9)
                g_max = round(t["global_max"] * max(t["proporcional"].get("piso", 0.0), min(1.0, v["valor"])), 1)
            out.append({"id": t["id"], "global_max": g_max, "motivo": f"{t['motivo']} ({dato})"})
    return out


def primera(areas: List[Dict[str, Any]], faltantes: List[Dict[str, Any]], compuertas_pasan: bool,
            cfg: Dict[str, Any], topes_activos: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """`areas` con `puntaje_ajustado` (ver ajustar_areas); `faltantes`: las filas abiertas de la base;
    `cfg`: scorecards completo o solo su sección "calificacion"; `topes_activos`: ver topes()."""
    c = cfg.get("calificacion", cfg)
    if not compuertas_pasan:
        return {"global": None, "confianza_global": None, "pd": None, "tramo": None, "semaforo": ROJO,
                "motivos": ["falla una compuerta: sin calificación hasta aportar lo que falta"]}
    con_dato = [a for a in areas if a.get("puntaje_ajustado") is not None and a["confianza"] > 0]
    den = sum(a["peso_global"] * a["confianza"] for a in con_dato)
    peso_total = sum(a["peso_global"] for a in areas)
    conf_global = round(den / peso_total, 3) if peso_total else 0.0
    if not den:
        return {"global": None, "confianza_global": conf_global, "pd": None, "tramo": None, "semaforo": AMARILLO,
                "motivos": ["ninguna área tiene datos suficientes para puntuar"]}
    g = sum(a["peso_global"] * a["puntaje_ajustado"] * a["confianza"] for a in con_dato) / den
    g = g_datos = round(g, 1)
    cob = round(sum(a["peso_global"] * a.get("cobertura_castiga", 1.0) for a in areas) / peso_total, 3)
    piso = (c.get("faltas") or {}).get("piso")
    if piso is not None and cob < 1:
        g = min(g_datos, round(cob * g_datos + (1 - cob) * piso, 1))
    sin_tope = g
    topes_activos = topes_activos or []
    if topes_activos:
        g = min(g, min(t["global_max"] for t in topes_activos))
    tr, p = tramo(g, c), pd(g, c)
    altas = [f for f in faltantes if f["severidad"] in ("alta", "siempre")]
    motivos = [f"global {g} sobre 100 (confianza {conf_global}): tramo {tr}, PD {100 * p:.2f} %"]
    if sin_tope < g_datos:
        motivos.append(f"faltan datos que dependen de la pyme (cobertura {100 * cob:.0f} %): "
                       f"el global baja de {g_datos} a {sin_tope}")
    for t in topes_activos:
        motivos.append(f"tope {t['id']}: {t['motivo']}; el global queda en {t['global_max']} como máximo"
                       + (f" (sin tope: {sin_tope})" if sin_tope > g else ""))
    if tr == ALTO:
        semaforo = ROJO
        motivos.append(f"tramo alto: el global queda bajo {c['tramos']['medio']}")
    elif not faltantes:
        semaforo = VERDE
        motivos.append("sin filas abiertas en la base de faltantes")
    else:
        semaforo = AMARILLO
        motivos.append(f"{len(faltantes)} filas abiertas en la base de faltantes ({len(altas)} de severidad alta): "
                       + ", ".join(f["id"] for f in faltantes[:5]))
    sin_dato = [a["area"] for a in areas if a.get("puntaje_ajustado") is None]
    if sin_dato:
        motivos.append("áreas sin dato (no cuentan como 0): " + ", ".join(sin_dato))
    return {"global": g, "confianza_global": conf_global, "pd": round(p, 5), "tramo": tr, "semaforo": semaforo,
            "motivos": motivos, "global_con_datos": g_datos, "cobertura_datos": cob,
            "global_sin_tope": sin_tope, "topes": topes_activos}



# ---------- referencias de la CMF y pérdida esperada ----------

SIN_GARANTIA, PTVG_HASTA_100, PTVG_SOBRE_100 = "sin_garantia", "ptvg_hasta_100", "ptvg_sobre_100"
ESCENARIOS_MORA = (("1-29", "mora de 1 a 29 días"), ("30-59", "mora de 30 a 59 días"), ("60-89", "mora de 60 a 89 días"))


def columna_cmf(ptvg: Optional[float]) -> str:
    if ptvg is None:
        return SIN_GARANTIA
    return PTVG_HASTA_100 if ptvg <= 1.0 else PTVG_SOBRE_100


def pi_generica(mora: str, columna: str, cfg: Dict[str, Any]) -> float:
    tabla = cfg["cmf_b1"]["genericas"]["pi"]
    return next(f[columna] for f in tabla if f["mora"] == mora)


def categoria_equivalente(pd_: Optional[float], cfg: Dict[str, Any]) -> Optional[str]:
    """La categoría de la cartera individual (A1…B4) con la menor PI >= PD del modelo; None si no hay PD o
    si la PD supera la PI de B4."""
    if pd_ is None:
        return None
    for c in sorted(cfg["cmf_b1"]["individual"]["categorias"], key=lambda c: c["pi"]):
        if c["pi"] >= pd_ - 1e-12:
            return c["categoria"]
    return None


def cmf(pd_: Optional[float], ptvg: Optional[float], cfg: Dict[str, Any]) -> Dict[str, Any]:
    col = columna_cmf(ptvg)
    sens = [{"escenario": texto, "pi": pi_generica(mora, col, cfg)} for mora, texto in ESCENARIOS_MORA]
    if col != PTVG_HASTA_100:
        sens.append({"escenario": "con garantía real, PTVG <= 100 %", "pi": pi_generica("0", PTVG_HASTA_100, cfg)})
    cat = categoria_equivalente(pd_, cfg)
    nota = ("PI del método estándar de la CMF para colocaciones comerciales genéricas (cap. B-1 §3.1.2 c), con 0 días "
            "de mora supuestos: sin informe de deuda de la CMF no se verifica la mora en el sistema. ")
    if pd_ is None:
        nota += "Sin PD del modelo no hay categoría equivalente."
    elif cat is None:
        nota += "La PD del modelo supera la PI de B4 (45 %): no tiene equivalente en la cartera normal ni subestándar."
    else:
        nota += f"Categoría equivalente: la de la cartera individual con la menor PI que cubre la PD del modelo ({cat})."
    return {"pi_estandar": pi_generica("0", col, cfg), "columna": col, "sensibilidad": sens,
            "categoria_equivalente": cat, "nota": nota}


def perdida_esperada(pd_: Optional[float], ead: Optional[float], cfg: Dict[str, Any]) -> Dict[str, Any]:
    """EL = PD × LGD × EAD, con EAD = monto solicitado y la LGD de referencia de scorecards.json."""
    c = cfg.get("calificacion", cfg)
    lgd = c["lgd_referencia"]
    el_pct = None if pd_ is None else round(pd_ * lgd, 6)
    return {"pd": pd_, "lgd": lgd, "lgd_fuente": c["lgd_fuente"], "ead": ead,
            "el_clp": None if el_pct is None or ead is None else round(pd_ * lgd * ead),
            "el_pct": el_pct,
            "nota": "referencia, no dato: la LGD no sale de la pyme sino de Basilea; EAD = monto solicitado"}


def con_referencias(cal: Dict[str, Any], vs_por_codigo: Dict[str, Dict[str, Any]], cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Devuelve la calificación con `cmf` y `perdida_esperada` (no la modifica)."""
    def v(codigo):
        x = vs_por_codigo.get(codigo)
        return None if x is None else x["valor"]
    return dict(cal, cmf=cmf(cal.get("pd"), v("ptvg"), cfg),
                perdida_esperada=perdida_esperada(cal.get("pd"), v("monto_solicitado"), cfg))
