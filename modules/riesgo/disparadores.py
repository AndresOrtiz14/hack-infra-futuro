"""Paso 4 de MODELO.md (§3): los disparadores T1–T13 revisan variables y cruces y crean dudas.

- `evaluar(n, vs_por_codigo, estados)` devuelve siempre los 13, activos o no, para la interfaz.
- `evaluar_con_filas(...)` además devuelve las filas de la base de faltantes de los activos.
- `informe(n)`: sanciones y sentencias de Croma. Son verificadas y la pyme no las puede cambiar, así que
  no van como pregunta: van al informe como información (MODELO.md §2).

Regla: una variable sin dato (None) no activa su disparador; nunca se trata como 0.
Umbrales en scorecards.json["disparadores"]. Evidencia: montos y meses de la pyme, nunca de terceros.
Función pura: no lee el reloj, la red ni el entorno.
"""
from __future__ import annotations

import statistics
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import estocastico
from .comun import CONECTADA
from .faltantes import (ALTA, AREA_VARIAS, BAJA, CONFIRMACION, DATO_FALTANTE, DUDA, MEDIA, SIEMPRE, fila)
from .variables import IVA, serie_principal

A1, A2, A3, A4, A5 = ("flujo_de_caja", "uso_de_fondos_y_capacidad_de_pago", "industria_y_negocio",
                      "gestion_y_vision", "identidad_y_socios")

# id: (nombre, regla, severidad, tipo, area, variable principal)
META = {
    "T1": ("Cobros por sobre el SII", "cobrado (PK, neto de IVA) > declarado (FA) en más del 10 % en 12 meses, "
           "o en más del 25 % en algún mes (la evidencia suma la probabilidad por bootstrap de los días de Payku). "
           "0.5.0: si Payku no lo muestra o no está, entradas del banco (BA, neto de IVA, sin traspasos propios ni "
           "préstamos) > declarado en más del 20 % en 12 meses o del 40 % en algún mes", ALTA, DUDA, A1, "x_payku_vs_sii"),
    "T2": ("ERP frente al SII", "ventas del ERP / ventas declaradas fuera de [0,85 ; 1,15]", MEDIA, DUDA, A4,
           "x_erp_vs_sii"),
    "T3": ("Deuda oculta", "compras del SII que no están en el ERP > 10 % de las compras", ALTA, DUDA, A2,
           "x_compras_sii_vs_erp"),
    "T4": ("Caída de ventas", "último trimestre < 70 % del promedio de 12 meses, o tendencia < −20 % anual", MEDIA,
           DUDA, A1, "ventas_tendencia"),
    "T5": ("Mes atípico", "2 o más meses sin ventas, o un mes > mediana + 3 × 1,4826 × MAD (≈ 3 desviaciones, "
           "filtro de Hampel)", MEDIA, DUDA, A1,
           "meses_sin_ventas"),
    "T6": ("Deuda fiscal", "deuda con la TGR sin convenio > 0, o un convenio con cuotas vencidas", ALTA, DUDA, A2,
           "deuda_tgr"),
    "T7": ("Atraso con proveedores", "más del 20 % de las facturas con más de 30 días sin pagar", MEDIA, DUDA, A2,
           "pct_atraso_30d"),
    "T8": ("Factoring intenso", "facturas de venta cedidas > 30 % de las ventas", MEDIA, DUDA, A2,
           "facturas_propias_cedidas"),
    "T9": ("Concentración", "el cliente principal > 40 % de las ventas", MEDIA, DUDA, A3,
           "concentracion_cliente_top1"),
    "T10": ("Capacidad de pago", "DSCR (flujo antes de la deuda / cuota nueva + cuotas vigentes) < 1,25", ALTA, DUDA,
            A2, "cobertura_cuota"),
    "T11": ("Dato clave faltante", "monto solicitado, plazo o destino de los fondos sin declarar", SIEMPRE,
            DATO_FALTANTE, A2, "monto_solicitado"),
    "T12": ("Fuente no conectada", "una fuente esperada vacía o fallida", MEDIA, DATO_FALTANTE, AREA_VARIAS,
            "fuentes_conectadas"),
    "T13": ("Contradicción interna", "margen negativo con flujo neto positivo, o caja negativa", BAJA, CONFIRMACION,
            A1, "margen_bruto"),
}
NOMBRE_FUENTE = {"ERP": "el ERP", "PK": "Payku", "FA": "Fapro (SII)", "CR": "Croma", "BA": "el banco (Fintoc)",
                 "PK+BA": "Payku o el banco (Fintoc)"}

Fila = Dict[str, Any]
Resultado = Tuple[bool, str, List[Fila]]


# ---------- formato legible (es-CL) ----------

def _num(x: float, dec: int = 0) -> str:
    t = f"{x:,.{dec}f}"
    return t.replace(",", "_").replace(".", ",").replace("_", ".")


def _m(x: Optional[float]) -> str:
    return "sin dato" if x is None else f"{_num(x / 1e6, 2 if abs(x) < 1e7 else 1)} M"


def _p(x: Optional[float]) -> str:
    return "sin dato" if x is None else f"{_num(100 * x, 1)} %"


def _x(x: Optional[float]) -> str:
    return "sin dato" if x is None else _num(x, 2)


def _rango(meses: List[str]) -> str:
    if not meses:
        return ""
    return meses[0] if len(meses) == 1 else f"{meses[0]} a {meses[-1]}"


def _id_meses(t: str, meses: List[str]) -> str:
    """T1-2026-03-06 (mismo año) o T1-2025-12-2026-02."""
    a, b = meses[0], meses[-1]
    return f"{t}-{a}" if a == b else (f"{t}-{a}-{b[5:]}" if a[:4] == b[:4] else f"{t}-{a}-{b}")


def _fila(t: str, id_: str, *, fuente: str, valor: Any, referencia: str, pregunta: str,
          variable: Optional[str] = None, area: Optional[str] = None, accionable: bool = True) -> Fila:
    _, _, sev, tipo, area_t, var_t = META[t]
    return fila(id_, area=area or area_t, tipo=tipo, disparador=t, variable=variable or var_t, severidad=sev,
                pregunta_objetivo=pregunta, fuente=fuente, valor=valor, referencia=referencia, accionable=accionable)


# ---------- reglas ----------

def t1(n, v, e, c) -> Resultado:
    total, peor = v("x_payku_vs_sii"), v("x_payku_vs_sii_max_mes")
    por_total = total is not None and total > c["total_max"]
    por_mes = peor is not None and peor > c["mes_max"]
    legible = f"Payku: 12 meses {_x(total)} · peor mes {_x(peor)}"
    if not (por_total or por_mes):
        return _t1_banco(n, v, c, legible)
    pk, fa = (n.get("pk") or {}).get("cobrado_mes") or {}, (n.get("fa") or {}).get("ventas_mes") or {}
    comunes = [m for m in n["meses"] if pk.get(m) and fa.get(m)]
    meses = [m for m in comunes if pk[m] / (1 + IVA) / fa[m] > c["mes_max"]] if por_mes else []
    if meses:
        id_, ref = _id_meses("T1", meses), _rango(meses)
    else:
        meses, id_, ref = comunes, "T1-12m", "12 meses"
    cobrado = sum(pk[m] for m in meses) / (1 + IVA)
    declarado = sum(fa[m] for m in meses)
    # Probabilidad (no cambia cuándo se activa): bootstrap de los días con cobros de Payku en los meses señalados
    umbral = c["total_max"] if id_ == "T1-12m" else c["mes_max"]
    dias = (n.get("pk") or {}).get("cobrado_dias_mes") or {}
    dist = estocastico.t1_bootstrap(dias, fa, meses, sorted({c["total_max"], c["mes_max"]}), c.get("estocastico"), IVA)
    texto_p = ""
    if dist:
        dist["umbral"] = umbral
        dist["prob_sobre_umbral"] = dist["prob"]["sobre_" + f"{umbral:g}".replace(".", "_")]
        lo, hi = dist["ic90"]
        texto_p = (f"; cociente {_x(dist['punto'])} (IC 90 % {_x(lo)} a {_x(hi)}), "
                   f"P(cociente > {_x(umbral)}) = {_p(dist['prob_sobre_umbral'])}")
        legible += f" · {ref}: P(> {_x(umbral)}) = {_p(dist['prob_sobre_umbral'])}, IC 90 % {_x(lo)} a {_x(hi)}"
    f = _fila(
        "T1", id_, fuente="PK+FA", referencia=ref,
        valor=f"cobrado por Payku {_m(cobrado)} (neto de IVA), declarado al SII {_m(declarado)}" + texto_p,
        pregunta=f"explicar por qué lo cobrado por Payku supera a lo declarado al SII en {ref}")
    f["evidencia"]["distribucion"] = dist
    return True, legible, [f]


def _t1_banco(n, v, c, legible_pk: str) -> Resultado:
    """0.5.0: lo mismo con las entradas del banco, cuando Payku no está o no muestra la diferencia (la pyme puede
    cobrar por transferencia o en efectivo y depositarlo). Umbrales más anchos que los de Payku: en el banco pueden
    quedar aportes del dueño o devoluciones. Sin bootstrap: el banco no trae días de venta."""
    total, peor = v("x_banco_vs_sii"), v("x_banco_vs_sii_max_mes")
    t_max, m_max = c.get("banco_total_max", 1.20), c.get("banco_mes_max", 1.40)
    legible = f"{legible_pk} · banco: 12 meses {_x(total)} · peor mes {_x(peor)}"
    por_total = total is not None and total > t_max
    por_mes = peor is not None and peor > m_max
    if not (por_total or por_mes):
        return False, legible, []
    ba, fa = (n.get("ba") or {}).get("entradas_mes") or {}, (n.get("fa") or {}).get("ventas_mes") or {}
    comunes = [m for m in n["meses"] if ba.get(m) and fa.get(m)]
    meses = [m for m in comunes if ba[m] / (1 + IVA) / fa[m] > m_max] if por_mes else []
    if meses:
        id_, ref = _id_meses("T1", meses), _rango(meses)
    else:
        meses, id_, ref = comunes, "T1-12m", "12 meses"
    entro = sum(ba[m] for m in meses) / (1 + IVA)
    declarado = sum(fa[m] for m in meses)
    f = _fila(
        "T1", id_, fuente="BA+FA", referencia=ref, variable="x_banco_vs_sii",
        valor=f"entró al banco {_m(entro)} (neto de IVA, sin traspasos propios ni préstamos), "
              f"declarado al SII {_m(declarado)}",
        pregunta=f"explicar por qué lo que entró al banco supera a lo declarado al SII en {ref}")
    f["evidencia"]["distribucion"] = None
    return True, legible, [f]


def t2(n, v, e, c) -> Resultado:
    x = v("x_erp_vs_sii")
    activo = x is not None and not (c["min"] <= x <= c["max"])
    legible = f"ERP / SII = {_x(x)}"
    if not activo:
        return False, legible, []
    erp_s, fa_s = (n.get("erp") or {}).get("ventas_mes") or {}, (n.get("fa") or {}).get("ventas_mes") or {}
    return True, legible, [_fila(
        "T2", "T2", fuente="ERP+FA", referencia="12 meses",
        valor=f"ventas en el ERP {_m(sum(erp_s.values()))}, declaradas al SII {_m(sum(fa_s.values()))}",
        pregunta="explicar por qué las ventas registradas en el ERP no calzan con las declaradas al SII")]


def t3(n, v, e, c) -> Resultado:
    x = v("x_compras_sii_vs_erp")
    legible = f"{_p(x)} de las compras"
    if not (x is not None and x > c["max"]):
        return False, legible, []
    docs_fa = (n.get("fa") or {}).get("compras_docs") or {}
    docs_erp = (n.get("erp") or {}).get("compras_docs") or {}
    ocultas = sum(m for k, m in docs_fa.items() if k not in docs_erp)  # solo el total: sin proveedores
    return True, legible, [_fila(
        "T3", "T3", fuente="FA+ERP", referencia="12 meses",
        valor=f"compras recibidas en el SII sin registro en el ERP: {_m(ocultas)} ({_p(x)} de las compras)",
        pregunta="explicar las facturas de compra que figuran en el SII pero no en el ERP "
                 "y si hay deudas con proveedores no registradas")]


def t4(n, v, e, c) -> Resultado:
    serie, fuentes = serie_principal(n)
    tend = v("ventas_tendencia")
    ratio = None
    if serie:
        vals = [serie[m] for m in n["meses"]]
        prom = statistics.mean(vals)
        ratio = statistics.mean(vals[-3:]) / prom if prom else None
    por_trim = ratio is not None and ratio < c["trimestre_sobre_promedio_min"]
    por_tend = tend is not None and tend < c["tendencia_min"]
    legible = f"último trimestre / promedio = {_x(ratio)} · tendencia {_p(tend)} anual"
    if not (por_trim or por_tend):
        return False, legible, []
    return True, legible, [_fila(
        "T4", "T4", fuente="+".join(fuentes), referencia=_rango(n["meses"][-3:]), valor=legible,
        variable="ventas_tendencia",
        pregunta="explicar la caída de las ventas en los últimos meses y si es pasajera")]


def t5(n, v, e, c) -> Resultado:
    sin_ventas = v("meses_sin_ventas")
    serie, fuentes = serie_principal(n)
    atipicos: List[str] = []
    umbral = None
    if serie:
        vals = [serie[m] for m in n["meses"]]
        med = statistics.median(vals)
        mad = statistics.median([abs(x - med) for x in vals])
        if mad > 0:  # con MAD 0 cualquier mes distinto sería "atípico"
            # mad_escala = 1,4826 lleva el MAD a la escala de una desviación estándar (Hampel); 1 = MAD crudo
            umbral = med + c["mad_k"] * c.get("mad_escala", 1.4826) * mad
            atipicos = [m for m in n["meses"] if serie[m] > umbral]
    por_cero = sin_ventas is not None and sin_ventas >= c["meses_sin_ventas_min"]
    legible = f"meses sin ventas: {sin_ventas if sin_ventas is not None else 'sin dato'} · " \
              f"meses sobre el umbral ({_m(umbral)} = mediana + {c['mad_k']:g} × {_num(c.get('mad_escala', 1.4826), 4)} " \
              f"× MAD): {len(atipicos)}"
    if not (por_cero or atipicos):
        return False, legible, []
    filas = []
    if por_cero:
        meses0 = [m for m in n["meses"] if serie and serie[m] == 0]
        filas.append(_fila("T5", "T5-sin-ventas", fuente="+".join(fuentes), referencia=", ".join(meses0),
                           valor=f"{sin_ventas} meses sin ventas", variable="meses_sin_ventas",
                           pregunta="explicar los meses sin ventas (cierre, temporada o ventas no registradas)"))
    if atipicos:
        filas.append(_fila("T5", _id_meses("T5", atipicos), fuente="+".join(fuentes), referencia=", ".join(atipicos),
                           valor="; ".join(f"{m}: {_m(serie[m])}" for m in atipicos) +
                           f" (umbral {_m(umbral)} = mediana + {c['mad_k']:g} × {_num(c.get('mad_escala', 1.4826), 4)} × MAD)",
                           variable="ventas_volatilidad",
                           pregunta=f"explicar el origen de las ventas inusualmente altas en {', '.join(atipicos)}"))
    return True, legible, filas


def t6(n, v, e, c) -> Resultado:
    deuda, atrasado = v("deuda_tgr"), v("convenio_tgr_atrasado")
    por_deuda = deuda is not None and deuda > c["deuda_max"]
    por_conv = atrasado is not None and atrasado == 1
    legible = f"deuda TGR sin convenio: {_m(deuda)} · convenio atrasado: " \
              f"{'sin dato' if atrasado is None else ('sí' if atrasado else 'no')}"
    if not (por_deuda or por_conv):
        return False, legible, []
    return True, legible, [_fila(
        "T6", "T6", fuente="FA", referencia="al corte", valor=legible,
        variable="deuda_tgr" if por_deuda else "convenio_tgr_atrasado",
        pregunta="confirmar si hay un plan para regularizar la deuda con la TGR (la deuda verificada no cambia)")]


def _umbral_simple(t: str, var: str, umbral: float, mayor: bool, formato: Callable, pregunta: str,
                   fuente: str, texto: str) -> Callable:
    def regla(n, v, e, c) -> Resultado:
        x = v(var)
        legible = f"{texto} {formato(x)}"
        activo = x is not None and (x > c[umbral] if mayor else x < c[umbral])
        if not activo:
            return False, legible, []
        return True, legible, [_fila(t, t, fuente=fuente, referencia="12 meses", valor=legible, pregunta=pregunta)]
    return regla


t7 = _umbral_simple("T7", "pct_atraso_30d", "pct_atraso_max", True, _p,
                    "explicar por qué hay facturas de proveedores con más de 30 días sin pagar", "ERP",
                    "facturas de compra con más de 30 días de atraso:")
t8 = _umbral_simple("T8", "facturas_propias_cedidas", "cedidas_max", True, _p,
                    "explicar por qué se ceden (factoring) tantas facturas de venta", "FA",
                    "facturas de venta cedidas:")
t9 = _umbral_simple("T9", "concentracion_cliente_top1", "top1_max", True, _p,
                    "explicar la relación con el cliente principal (contrato, antigüedad, plan si se pierde)", "FA",
                    "participación del cliente principal en las ventas con factura:")


def t10(n, v, e, c) -> Resultado:
    cob, cuota, serv = v("cobertura_cuota"), v("cuota_estimada"), v("servicio_deuda_vigente") or 0
    flujo = None if cob is None or cuota is None else cob * (cuota + serv)
    legible = (f"DSCR = {_x(cob)} (flujo antes de la deuda {_m(flujo)} / cuota estimada {_m(cuota)} + "
               f"cuotas vigentes {_m(serv)})")
    if not (cob is not None and cob < c["cobertura_min"]):
        return False, legible, []
    monto, plazo = n["dec"].get("monto_solicitado"), n["dec"].get("plazo_meses")
    return True, legible, [_fila(
        "T10", "T10", fuente="ERP+DEC", referencia=f"promedio 12 meses; crédito de {_m(monto)} a {plazo} meses",
        valor=legible,
        pregunta="explicar con qué flujo se pagará la cuota (ingresos nuevos por la inversión, otros ingresos) "
                 "o si conviene otro monto o plazo")]


def t11(n, v, e, c) -> Resultado:
    dec = n["dec"]
    faltan = [k for k, x in (("monto", dec.get("monto_solicitado")), ("plazo", dec.get("plazo_meses")),
                             ("destino", dec.get("destino_fondos"))) if not x]
    legible = f"monto {_m(dec.get('monto_solicitado'))} · plazo {dec.get('plazo_meses') or 'sin dato'} · " \
              f"destino {dec.get('destino_fondos') or 'sin dato'}"
    if not faltan:
        return False, legible, []
    return True, legible, [_fila(
        "T11", "T11", fuente="DEC", referencia="formulario", valor="falta: " + ", ".join(faltan),
        variable="monto_solicitado" if "monto" in faltan else "destino_fondos",
        pregunta="conocer el monto solicitado, el plazo en meses y el destino de los fondos")]


def t12(n, v, e, c) -> Resultado:
    """0.5.0: además de las fuentes esperadas una a una, grupos donde basta una (cobros: Payku o el banco)."""
    faltan = [f for f in c["fuentes_esperadas"] if e.get(f) != CONECTADA]
    grupos = c.get("grupos_esperados") or {}
    faltan_g = [g for g, fs in grupos.items() if not any(e.get(f) == CONECTADA for f in fs)]
    legible = ", ".join([f"{f}: {e.get(f)}" for f in c["fuentes_esperadas"]] +
                        [f"{g} ({' o '.join(fs)}): {'ninguna' if g in faltan_g else 'ok'}" for g, fs in grupos.items()])
    if not faltan and not faltan_g:
        return False, legible, []
    motivos = n.get("motivos") or {}
    filas = [_fila(
        "T12", f"T12-{f}", fuente=f, referencia="al corte", valor=f"{e.get(f)} ({motivos.get(f) or 'sin motivo'})",
        area=c["area_por_fuente"].get(f, AREA_VARIAS),
        pregunta=f"conectar {NOMBRE_FUENTE.get(f, f)} o explicar por qué no se puede") for f in faltan]
    for g in faltan_g:
        fs = grupos[g]
        clave = "+".join(fs)
        filas.append(_fila(
            "T12", f"T12-{g}", fuente=clave, referencia="al corte",
            valor=" · ".join(f"{f}: {e.get(f)} ({motivos.get(f) or 'sin motivo'})" for f in fs),
            area=c["area_por_fuente"].get(g, AREA_VARIAS),
            pregunta=f"conectar {NOMBRE_FUENTE.get(clave, ' o '.join(fs))} o explicar por qué no se puede"))
    return True, legible, filas


def t13(n, v, e, c) -> Resultado:
    margen, flujo, caja = v("margen_bruto"), v("flujo_neto_mes"), v("caja_hoy")
    por_margen = margen is not None and flujo is not None and margen < 0 < flujo
    por_caja = caja is not None and caja < 0
    legible = f"margen {_p(margen)} · flujo neto {_m(flujo)} · caja {_m(caja)}"
    if not (por_margen or por_caja):
        return False, legible, []
    return True, legible, [_fila(
        "T13", "T13", fuente="ERP", referencia="12 meses", valor=legible,
        variable="margen_bruto" if por_margen else "caja_hoy",
        pregunta="confirmar los costos y saldos del ERP: el margen o la caja no calzan con el flujo")]


REGLAS = {"T1": t1, "T2": t2, "T3": t3, "T4": t4, "T5": t5, "T6": t6, "T7": t7, "T8": t8, "T9": t9,
          "T10": t10, "T11": t11, "T12": t12, "T13": t13}


def evaluar_con_filas(n: Dict[str, Any], vs_por_codigo: Dict[str, Dict[str, Any]], estados: Dict[str, str],
                      cfg: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Fila]]:
    umbrales = cfg.get("disparadores") or {}

    def v(codigo: str) -> Any:
        x = vs_por_codigo.get(codigo)
        return None if x is None else x["valor"]

    lista, filas = [], []
    for t, regla in REGLAS.items():
        nombre, texto, sev, tipo, area, variable = META[t]
        c = dict(umbrales.get(t) or {})
        if t == "T1":
            c["estocastico"] = cfg.get("estocastico")
        activo, valor, fs = regla(n, v, estados, c)
        lista.append({"id": t, "nombre": nombre, "regla": texto, "activo": activo, "valor": valor,
                      "severidad": sev, "tipo": tipo, "area": area, "variable": variable,
                      "filas": [f["id"] for f in fs]})
        filas.extend(fs)
    return lista, filas


def evaluar(n: Dict[str, Any], vs_por_codigo: Dict[str, Dict[str, Any]], estados: Dict[str, str],
            cfg: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """Los 13 disparadores: `{id, nombre, regla, activo, valor, severidad, tipo, area, variable, filas}`."""
    if cfg is None:
        from .scorecard import cargar_config
        cfg = cargar_config()
    return evaluar_con_filas(n, vs_por_codigo, estados, cfg)[0]


def informe(n: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Sanciones, sentencias y cobranzas de Croma: información verificada para la pyme, no preguntas.
    Sin nombres: solo el rol (socio, representante, empresa), la fecha y la referencia pública."""
    out = []
    for c in (n.get("cr") or {}).get("coincidencias") or []:
        if c["tipo"] == "sancion":
            texto = ("sanción de la CMF" if c["exacta"] else "posible sanción de la CMF (nombre parecido)")
        elif c["tipo"] == "cobranza_laboral":
            texto = "causa de cobranza laboral"
        else:
            texto = f"sentencia ({c['tipo'].replace('_', ' ')})"
        out.append({"id": f"CR-{c.get('referencia')}", "area": A5, "fuente": "CR", "tipo": c["tipo"],
                    "rol": c["rol"], "exacta": c["exacta"], "fecha": c.get("fecha"),
                    "referencia": c.get("referencia"), "resultado": c.get("resultado"),
                    "texto": f"{texto} que involucra a un {c['rol']} ({c.get('fecha') or 'sin fecha'})",
                    "accionable": False})
    return out
