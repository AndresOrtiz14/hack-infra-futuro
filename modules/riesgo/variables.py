"""Capa 3: variables de VARIABLES.md desde el normalizado. Funciones puras.

Cada variable lleva su calidad: `verificado` (lo registra un tercero: Payku, SII vía Fapro, CMF o PJUD
vía Croma), `declarado` (lo dice la pyme: su ERP o el formulario) o `derivado` (mezcla; toma la peor).
`valor = None` significa "sin dato" y trae `motivo_sin_dato`; nunca se rellena con 0.
"""
from __future__ import annotations

import math
import statistics
from datetime import date
from typing import Any, Dict, List, Optional, Tuple

from . import estocastico


VERIFICADO, DECLARADO, DERIVADO = "verificado", "declarado", "derivado"
CALIDAD_FUENTE = {"PK": VERIFICADO, "FA": VERIFICADO, "CR": VERIFICADO, "BA": VERIFICADO, "ERP": DECLARADO,
                  "DEC": DECLARADO}
# 0.5.0: una variable que falta "castiga" (baja el global, ver calificacion.primera) si falta porque la pyme no
# conectó una fuente o no declaró algo. Payku y el banco se reemplazan entre sí: con uno basta.
FUENTES_EXTERNAS = ("ERP", "PK", "FA", "CR", "BA")
ALTERNATIVAS = {"PK": ("BA",), "BA": ("PK",)}
# Umbrales de coherencia con el SII: los de T1, T2 y T3 (se leen de scorecards.json) y el rango del banco.
COHERENCIA = {"payku_max": 1.10, "erp_min": 0.85, "erp_max": 1.15, "compras_max": 0.10,
              "banco_min": 0.70, "banco_max": 1.20}
TASA_MENSUAL_REFERENCIA = 0.02  # para estimar la cuota; parámetro, no dato
# Escenario de estrés (EBA/GL/2020/06, análisis de sensibilidad): se sobrescribe con scorecards.json["estres"]
ESTRES = {"caida_ventas": 0.20, "alza_tasa_anual": 0.02}
DIAS_ANO = 365
IVA = 0.19
GARANTIAS_REALES = ("hipoteca", "prenda", "inmueble")  # PTVG solo con garantía real (CMF B-1); aval o FOGAPE no
AREAS = ("flujo_de_caja", "uso_de_fondos_y_capacidad_de_pago", "industria_y_negocio",
         "gestion_y_vision", "identidad_y_socios")


def _calidad(fuentes: List[str]) -> str:
    calidades = {CALIDAD_FUENTE.get(f, DERIVADO) for f in fuentes}
    if len(calidades) == 1:
        return calidades.pop()
    return DECLARADO if DECLARADO in calidades else DERIVADO


def var(codigo: str, area: str, valor: Any, unidad: str, fuentes: List[str],
        motivo_sin_dato: Optional[str] = None, calidad: Optional[str] = None) -> Dict[str, Any]:
    if isinstance(valor, float) and (math.isnan(valor) or math.isinf(valor)):
        valor = None
    return {
        "codigo": codigo, "area": area, "grupo": "area" if area in AREAS else area,  # area | cruces | calidad
        "valor": valor, "unidad": unidad,
        "fuente": "+".join(fuentes), "calidad": calidad or _calidad(fuentes),
        "motivo_sin_dato": None if valor is not None else (motivo_sin_dato or "sin_dato"),
    }


def serie_principal(n: Dict[str, Any]) -> Tuple[Optional[Dict[str, int]], List[str]]:
    """Ventas por mes: SII (Fapro) primero, luego Payku, luego el ERP."""
    for fuente, llave, campo in (("FA", "fa", "ventas_mes"), ("PK", "pk", "cobrado_mes"), ("ERP", "erp", "ventas_mes"),
                                 ("BA", "ba", "entradas_mes")):
        serie = (n.get(llave) or {}).get(campo)
        if serie and any(serie.values()):
            return serie, [fuente]
    return None, []


def pendiente_log_anual(valores: List[int]) -> Optional[float]:
    """Pendiente de log(ventas) por mes × 12: crecimiento anual aproximado (0,10 ≈ +10 %)."""
    pts = [(i, math.log(v)) for i, v in enumerate(valores) if v > 0]
    if len(pts) < 6:
        return None
    mx = statistics.mean(x for x, _ in pts)
    my = statistics.mean(y for _, y in pts)
    den = sum((x - mx) ** 2 for x, _ in pts)
    return sum((x - mx) * (y - my) for x, y in pts) / den * 12 if den else None


def cuota_francesa(monto: int, plazo_meses: int, tasa: float = TASA_MENSUAL_REFERENCIA) -> int:
    return round(monto * tasa / (1 - (1 + tasa) ** -plazo_meses))


def _cociente(a: Optional[float], b: Optional[float]) -> Optional[float]:
    return a / b if a is not None and b else None


def _suma(serie: Optional[Dict[str, int]]) -> Optional[int]:
    return sum(serie.values()) if serie else None


def crecimiento_anual(valores: List[int]) -> Optional[float]:
    """Ventas de los últimos 12 meses / 12 meses anteriores − 1. Requiere 24 meses; con menos, None."""
    if len(valores) < 24:
        return None
    previo = sum(valores[-24:-12])
    return sum(valores[-12:]) / previo - 1 if previo else None


def con_distribucion(v: Dict[str, Any], distribucion: Optional[Dict[str, Any]], motivo: Optional[str]) -> None:
    """Campo opcional `distribucion` (estocastico.py); si es None, `motivo_sin_distribucion` dice por qué."""
    v["distribucion"] = distribucion
    v["motivo_sin_distribucion"] = None if distribucion is not None else (motivo or "sin_dato")


def umbrales_coherencia(cfg: Optional[Dict[str, Any]]) -> Dict[str, float]:
    """Los umbrales de T1 (Payku/SII y banco/SII), T2 (ERP/SII) y T3 (compras) de scorecards.json, y el piso del
    banco. Calzar con el SII (coherencia_con_sii) usa los mismos topes que activan las dudas."""
    d = (cfg or {}).get("disparadores") or {}
    u = dict(COHERENCIA)
    u["payku_max"] = (d.get("T1") or {}).get("total_max", u["payku_max"])
    u["banco_max"] = (d.get("T1") or {}).get("banco_total_max", u["banco_max"])
    u["erp_min"] = (d.get("T2") or {}).get("min", u["erp_min"])
    u["erp_max"] = (d.get("T2") or {}).get("max", u["erp_max"])
    u["compras_max"] = (d.get("T3") or {}).get("max", u["compras_max"])
    u.update({k: v for k, v in ((cfg or {}).get("coherencia_con_sii") or {}).items() if not k.startswith("_")})
    return u


def marcar_faltas(V: List[Dict[str, Any]], estados: Dict[str, Any]) -> None:
    """`falta_castiga` en cada variable: True si no tiene dato porque la pyme no conectó una de sus fuentes (y
    tampoco la alternativa) o porque no declaró algo. Si las fuentes están y el dato no existe (no vende a
    crédito, el mapeo del F29 pendiente), no castiga."""
    def conectada(f: str) -> bool:
        return estados.get(f) == "conectada"
    for v in V:
        if v["valor"] is not None:
            v["falta_castiga"] = False
            continue
        fs = [f for f in (v["fuente"] or "").split("+") if f]
        sin_conectar = [f for f in fs if f in FUENTES_EXTERNAS and not conectada(f)
                        and not any(conectada(a) for a in ALTERNATIVAS.get(f, ()))]
        v["falta_castiga"] = bool(sin_conectar) or "DEC" in fs


def calcular(n: Dict[str, Any], estres: Optional[Dict[str, float]] = None,
             estoc: Optional[Dict[str, Any]] = None,
             coherencia: Optional[Dict[str, float]] = None) -> List[Dict[str, Any]]:
    """`estres`: {caida_ventas, alza_tasa_anual, dscr_minimo}; por defecto ESTRES (scorecards.json["estres"] lo
    reemplaza). `estoc`: parámetros de scorecards.json["estocastico"] (semilla, n_sim, bloques, mínimos)."""
    estres = dict(ESTRES, **(estres or {}))
    ec = estocastico.config(estoc)
    pk, fa, erp, cr = n.get("pk") or {}, n.get("fa") or {}, n.get("erp") or {}, n.get("cr")
    ba = n.get("ba") or {}
    u_coh = dict(COHERENCIA, **(coherencia or {}))
    dec = n["dec"]
    V: List[Dict[str, Any]] = []
    A1, A2, A3, A4, A5 = AREAS

    # ---- A1 flujo de caja ----
    serie, f_serie = serie_principal(n)
    valores = [serie[m] for m in n["meses"]] if serie else []
    nivel = statistics.median(valores) if valores else None
    V.append(var("ventas_nivel", A1, nivel, "CLP/mes", f_serie, "sin_serie_de_ventas"))
    V.append(var("ventas_tendencia", A1, pendiente_log_anual(valores) if valores else None, "fraccion/año", f_serie,
                 "menos_de_6_meses"))
    media = statistics.mean(valores) if valores else None
    V.append(var("ventas_volatilidad", A1,
                 (statistics.pstdev(valores) / media) if valores and media else None, "coef_variacion", f_serie))
    # CV robusto (informativo, no puntúa): escala · MAD / mediana; un mes extremo casi no lo mueve
    con_venta = [x for x in valores if x > 0]
    suf_cv = len(con_venta) >= ec["min_obs"]["mediana_mad"]
    V.append(var("ventas_cv_robusto", A1, estocastico.cv_robusto(valores, ec["mad_escala"]) if suf_cv else None,
                 "coef_variacion", f_serie, "menos_de_6_meses_con_ventas" if valores else "sin_serie_de_ventas"))
    con_distribucion(V[-1], estocastico.bootstrap_cv_robusto(valores, ec) if V[-1]["valor"] is not None else None,
                     V[-1]["motivo_sin_dato"])
    V.append(var("meses_sin_ventas", A1, sum(1 for v in valores if v == 0) if valores else None, "meses", f_serie))
    V.append(var("tasa_anulacion", A1,
                 _cociente(pk.get("n_rechazadas_o_anuladas"), pk.get("n_transacciones")), "fraccion", ["PK"],
                 "payku_no_conectado"))
    # Ventas y costo de la misma fuente: el ERP si trae costo en la mayoría de las ventas; si no, ventas y compras
    # del SII (compras como proxy del costo). La misma base sirve al margen bruto, al EBITDA y al estrés.
    if erp.get("costo_mes") and (erp.get("pct_ventas_sin_costo") or 0) < 0.5:
        v, c, f_vc = _suma(erp["ventas_mes"]), _suma(erp["costo_mes"]), ["ERP"]
        V.append(var("margen_bruto", A1, _cociente((v or 0) - (c or 0), v), "fraccion", ["ERP"]))
    else:
        v, c, f_vc = _suma(fa.get("ventas_mes")), _suma(fa.get("compras_mes")), ["FA"]
        V.append(var("margen_bruto", A1, _cociente(v - c, v) if v and c is not None else None, "fraccion", ["FA"],
                     "sin_costo_ni_compras", calidad=DERIVADO))
    margen = V[-1]["valor"]
    ventas_mes_base = v / len(n["meses"]) if v and n["meses"] else None
    # EBITDA proxy (investigación §2): ventas netas − costo de ventas (o compras del SII) − gastos operativos pagados
    # (egresos del ERP que no son compras, impuestos ni pagos financieros). Sin intereses ni impuestos.
    gastos_op = _suma(erp.get("gastos_operativos_mes"))
    ebitda_12m = (v - c - gastos_op) if v and c is not None and gastos_op is not None else None
    motivo_ebitda = "sin_ventas_o_costo" if not v or c is None else "egresos_del_erp_sin_clasificar"
    V.append(var("ebitda_mes", A1, None if ebitda_12m is None else ebitda_12m / len(n["meses"]), "CLP/mes",
                 f_vc + (["ERP"] if f_vc != ["ERP"] else []), motivo_ebitda, calidad=DERIVADO))
    V.append(var("margen_ebitda", A1, _cociente(ebitda_12m, v), "fraccion", f_vc + (["ERP"] if f_vc != ["ERP"] else []),
                 motivo_ebitda, calidad=DERIVADO))
    # Flujo, caja y egresos: del ERP; sin ERP, del banco (Fintoc, 0.5.0), que además es verificado.
    flujo, f_flujo = erp.get("flujo_mes"), ["ERP"]
    if not flujo and ba.get("flujo_mes"):
        flujo, f_flujo = ba["flujo_mes"], ["BA"]
    flujo_prom = statistics.mean(flujo.values()) if flujo else None
    V.append(var("flujo_neto_mes", A1, flujo_prom, "CLP/mes", f_flujo, "erp_sin_movimientos"))
    caja, egresos, f_caja = erp.get("caja"), erp.get("egresos_mes"), ["ERP"]
    if caja is None and ba.get("saldo") is not None:
        caja, egresos, f_caja = ba["saldo"], ba.get("salidas_mes"), ["BA"]
    V.append(var("caja_hoy", A1, caja, "CLP", f_caja, "erp_sin_cuentas"))
    V.append(var("meses_de_caja", A1, _cociente(caja, statistics.mean(egresos.values()) if egresos else None),
                 "meses", f_caja))
    V.append(var("dso", A1, erp.get("dso"), "dias", ["ERP"], "sin_ventas_a_credito"))
    # DPO = CxP pendiente / compras de 12 meses × 365, ambos con IVA y del ERP (el SII no trae pagos).
    compras_erp = _suma(erp.get("compras_mes"))
    dpo = _cociente(erp.get("cxp_pendiente"), compras_erp * (1 + IVA) if compras_erp else None)
    V.append(var("dpo", A1, None if dpo is None else dpo * DIAS_ANO, "dias", ["ERP"], "erp_sin_compras"))
    # ciclo de caja sin DIO (no hay inventario en el modelo común; en panadería es casi 0)
    dso_v = erp.get("dso")
    V.append(var("ciclo_caja", A1, dso_v - V[-1]["valor"] if dso_v is not None and V[-1]["valor"] is not None else None,
                 "dias", ["ERP"], "falta_dso_o_dpo"))
    V.append(var("crecimiento_anual", A1, crecimiento_anual(valores) if valores else None, "fraccion", f_serie,
                 "menos_de_24_meses" if valores else "sin_serie_de_ventas"))
    ventas_erp = erp.get("ventas_mes") or {}
    V.append(var("cxc_vencidas", A1, _cociente(erp.get("cxc_vencida"), ventas_erp.get(n["meses"][-1])), "meses_de_venta",
                 ["ERP"]))

    # ---- A2 uso de fondos y capacidad de pago ----
    monto, plazo = dec.get("monto_solicitado"), dec.get("plazo_meses")
    V.append(var("monto_solicitado", A2, monto, "CLP", ["DEC"], "no_declarado"))
    V.append(var("destino_fondos", A2, dec.get("destino_fondos"), "categoria", ["DEC"], "no_declarado"))
    cuota = cuota_francesa(monto, int(plazo)) if monto and plazo else None
    V.append(var("cuota_estimada", A2, cuota, "CLP/mes", ["DEC"], "falta_monto_o_plazo", calidad=DERIVADO))
    # Servicio de la deuda que ya paga (0.5.3, simétrico): el mayor entre lo declarado, los pagos financieros del ERP
    # y los del banco. Antes el numerador sumaba de vuelta los financieros del ERP y el denominador usaba lo declarado:
    # declarar menos (o una compra a crédito leída como cuota) subía el DSCR; y la deuda que solo pagaba el banco no
    # se veía.
    vigentes = dec.get("cuotas_vigentes_mes")
    fin_erp, fin_ba = erp.get("financieros_mes"), ba.get("financieros_mes")
    prom_erp = statistics.mean(fin_erp.values()) if fin_erp else None
    prom_ba = statistics.mean(fin_ba.values()) if fin_ba else None
    if f_flujo == ["BA"]:
        # el flujo del banco ya descontó lo que la pyme paga: se suma de vuelta lo pagado (o lo declarado si la glosa
        # no se reconoce)
        fin = {m: max((fin_ba or {}).get(m) or 0, vigentes or 0) for m in n["meses"]} if (fin_ba or vigentes) else None
    else:
        fin = fin_erp
    fin_prom = statistics.mean(fin.values()) if fin else None
    candidatos = [(vigentes, "DEC"), (prom_erp or None, "ERP"), (prom_ba or None, "BA")]
    candidatos = [(x, f) for x, f in candidatos if x is not None]
    if candidatos:
        servicio_v = max(x for x, _ in candidatos)
        f_serv = [f for x, f in candidatos if x == servicio_v][:1]
        V.append(var("servicio_deuda_vigente", A2, servicio_v, "CLP/mes", f_serv))
    else:
        V.append(var("servicio_deuda_vigente", A2, None, "CLP/mes", ["ERP"], "no_declarado_ni_detectado"))
    servicio = V[-1]["valor"] or 0  # sin dato: se supone sin deuda vigente (se pregunta en la entrevista)
    # DSCR: flujo antes del servicio de la deuda (el flujo del ERP + los pagos financieros que ya descontó)
    # / (cuota nueva + cuotas vigentes).
    flujo_antes = flujo_prom + (fin_prom or 0) if flujo_prom is not None else None
    V.append(var("cobertura_cuota", A2, _cociente(flujo_antes, cuota + servicio if cuota else None), "veces",
                 f_flujo + ["DEC"], "falta_flujo_o_cuota", calidad=DERIVADO))
    # 0.5.3: ¿la caja cubre el déficit de la cuota durante todo el plazo? (lo mira el tope no_cubre_cuota). La caja
    # no cuenta los préstamos recibidos en los últimos 3 meses (un desembolso justo antes del corte no es holgura).
    # `caja_holgura_meses`: meses de egresos que quedan en caja después de pagar todo el déficit del plazo.
    holgura = None
    if cuota and flujo_antes is not None and caja is not None and egresos:
        deficit = max(0.0, cuota + servicio - flujo_antes)
        recientes = sum(list((ba.get("prestamos_mes") or {}).values())[-3:])
        eg = statistics.mean(egresos.values())
        holgura = ((caja - recientes) - deficit * int(plazo)) / eg if eg > 0 else None
    V[-1]["caja_holgura_meses"] = holgura
    # Estrés: ventas −caida_ventas (se pierde ese tramo del margen bruto; los costos fijos quedan) y tasa
    # + alza_tasa_anual/12 al mes en la cuota nueva (las cuotas vigentes se suponen a tasa fija).
    cuota_e = cuota_francesa(monto, int(plazo), TASA_MENSUAL_REFERENCIA + estres["alza_tasa_anual"] / 12) \
        if monto and plazo else None
    flujo_e = (flujo_antes - estres["caida_ventas"] * ventas_mes_base * margen
               if None not in (flujo_antes, ventas_mes_base, margen) else None)
    V.append(var("cobertura_cuota_estresada", A2, _cociente(flujo_e, cuota_e + servicio if cuota_e else None), "veces",
                 f_flujo + ["DEC"], "falta_flujo_margen_o_cuota", calidad=DERIVADO))
    # Monte Carlo por bloques del flujo antes de la deuda (el mismo numerador del DSCR puntual) y estrés en los
    # mismos escenarios; el `valor` puntual, sus tramos y T10 no cambian.
    cob = V[[x["codigo"] for x in V].index("cobertura_cuota")]
    meses_mov = (erp if f_flujo == ["ERP"] else ba).get("meses_con_movimientos") or 0
    dist, motivo_dist = None, None
    if cob["valor"] is None:
        motivo_dist = cob["motivo_sin_dato"]
    elif meses_mov < ec["min_obs"]["montecarlo"]:
        motivo_dist = f"menos_de_{ec['min_obs']['montecarlo']}_meses_de_flujo ({meses_mov})"
    else:
        flujo_m = [flujo[m] + ((fin or {}).get(m) or 0) for m in n["meses"]]
        serie_vc = (erp if f_vc == ["ERP"] else fa).get("ventas_mes") or {}
        ventas_m = [serie_vc.get(m, 0) for m in n["meses"]] if serie_vc and margen is not None else None
        dist = estocastico.dscr_montecarlo(
            flujo_m, cuota + servicio, ec, ventas=ventas_m, margen=margen,
            cuota_total_estresada=(cuota_e + servicio) if cuota_e else None, caida_ventas=estres["caida_ventas"],
            alza_tasa_anual=estres["alza_tasa_anual"], umbrales_estres=[estres.get("dscr_minimo", 1.2)])
    con_distribucion(cob, dist, motivo_dist)
    # Punto de equilibrio: ventas mensuales para DSCR = 1 (valor) y 1,25 (`detalle`), contra la mediana de ventas
    # de la misma fuente del margen.
    serie_vc = (erp if f_vc == ["ERP"] else fa).get("ventas_mes") or {}
    vals_vc = [serie_vc[m] for m in n["meses"] if serie_vc.get(m)]
    eq = (estocastico.equilibrio_cuota(flujo_antes, ventas_mes_base, statistics.median(vals_vc), margen,
                                       cuota + servicio, ec["umbrales_dscr"])
          if None not in (flujo_antes, ventas_mes_base, margen) and cuota and vals_vc else None)
    motivo_eq = ("falta_flujo_margen_o_cuota" if None in (flujo_antes, ventas_mes_base, margen) or not cuota
                 else "margen_no_positivo")
    V.append(var("ventas_equilibrio_cuota", A2, eq["ventas_necesarias"]["dscr_1"] if eq else None, "CLP/mes",
                 f_vc + ["DEC"] + (["ERP"] if f_vc != ["ERP"] else []), motivo_eq, calidad=DERIVADO))
    V[-1]["detalle"] = eq
    V.append(var("carga_cuota_ventas", A2, _cociente(cuota + servicio if cuota else None, nivel), "fraccion",
                 f_serie + ["DEC"], "falta_cuota_o_ventas", calidad=DERIVADO))
    ventas_12m = sum(valores) if valores else None
    V.append(var("monto_sobre_ventas", A2, _cociente(monto, ventas_12m), "fraccion", f_serie + ["DEC"],
                 "falta_monto_o_ventas", calidad=DERIVADO))
    deuda = dec.get("deuda_financiera")
    ebitda_v = V[[x["codigo"] for x in V].index("ebitda_mes")]["valor"]
    if deuda is None:
        d_e, motivo_de = None, "deuda_no_declarada"
    elif ebitda_v is None:
        d_e, motivo_de = None, "sin_ebitda"
    elif ebitda_v <= 0:
        d_e, motivo_de = (0.0, None) if deuda == 0 else (None, "ebitda_no_positivo")
    else:
        d_e, motivo_de = deuda / (ebitda_v * 12), None
    V.append(var("deuda_financiera_ebitda", A2, d_e, "veces", ["DEC", "ERP"], motivo_de, calidad=DECLARADO))
    gv, gt = dec.get("garantia_valor"), (dec.get("garantia_tipo") or "").lower()
    real = gv and (not gt or any(gt.startswith(r) for r in GARANTIAS_REALES))
    V.append(var("ptvg", A2, _cociente(monto, gv) if real else None, "fraccion", ["DEC"],
                 "garantia_no_real" if gv and not real else "sin_garantia_real", calidad=DECLARADO))
    V.append(var("cxp_facturada_30d", A2, _cociente(fa.get("monto_pagar_30d"), nivel), "meses_de_venta", ["FA"],
                 "fapro_sin_dato"))
    V.append(var("pct_atraso_30d", A2, erp.get("pct_compras_atraso_30d"), "fraccion", ["ERP"]))
    V.append(var("dias_atraso_prov", A2, erp.get("dias_atraso_prov"), "dias", ["ERP"]))
    V.append(var("facturas_propias_cedidas", A2, _cociente(fa.get("monto_cedido"), _suma(fa.get("ventas_mes"))),
                 "fraccion", ["FA"], "fapro_sin_dato"))
    V.append(var("deuda_tgr", A2, fa.get("deuda_tgr_sin_convenio"), "CLP", ["FA"], "fapro_sin_tgr"))
    atrasado = fa.get("convenio_tgr_atrasado")
    V.append(var("convenio_tgr_atrasado", A2, None if atrasado is None else int(atrasado), "si_no", ["FA"],
                 "fapro_sin_tgr"))
    V.append(var("f29_al_dia", A2, None, "si_no", ["FA"], "mapeo_de_casillas_f29_por_verificar"))

    # ---- A3 industria y negocio ----
    inicio = fa.get("inicio_actividades")
    corte = date.fromisoformat(n["corte"])
    antig = None
    if inicio:
        d = date.fromisoformat(inicio)
        antig = (corte.year - d.year) * 12 + corte.month - d.month
    V.append(var("antiguedad_meses", A3, antig, "meses", ["FA"], "fapro_sin_perfil"))
    tramo = fa.get("tramo")
    V.append(var("tramo_ventas_sii", A3, tramo if tramo and tramo != 1 else None, "tramo", ["FA"],
                 "tramo_sin_informacion"))
    cli, prov = fa.get("clientes_part"), fa.get("proveedores_part")
    V.append(var("concentracion_cliente_top1", A3, cli[0] if cli else None, "fraccion", ["FA"],
                 "sin_ventas_con_factura"))
    V.append(var("top5_clientes", A3, sum(cli[:5]) if cli else None, "fraccion", ["FA"], "sin_ventas_con_factura"))
    V.append(var("hhi_clientes", A3, sum(s * s for s in cli) if cli else None, "indice", ["FA"],
                 "sin_ventas_con_factura"))
    V.append(var("concentracion_prov_top1", A3, prov[0] if prov else None, "fraccion", ["FA"], "sin_compras"))

    # ---- A4 gestión y visión ----
    V.append(var("uso_erp", A4, (erp["meses_con_documentos"] / len(n["meses"])) if erp else None, "fraccion", ["ERP"],
                 "erp_no_conectado"))
    x_erp_sii = _cociente(_suma(erp.get("ventas_mes")), _suma(fa.get("ventas_mes")))
    partes = [x for x in (erp.get("saldos_conciliados"),
                          None if erp.get("pct_ventas_sin_costo") is None else 1 - erp["pct_ventas_sin_costo"],
                          None if x_erp_sii is None else max(0.0, 1 - abs(x_erp_sii - 1))) if x is not None]
    V.append(var("orden_contable", A4, statistics.mean(partes) if partes else None, "indice", ["ERP", "FA"],
                 "erp_no_conectado", calidad=DERIVADO))
    V.append(var("pct_nc_sobre_ventas", A4, fa.get("nc_sobre_ventas"), "fraccion", ["FA"], "fapro_sin_dato"))
    V.append(var("pct_facturas_reclamadas", A4, fa.get("reclamadas_sobre_ventas"), "fraccion", ["FA"], "fapro_sin_dato"))

    # ---- A5 identidad y socios ----
    socios = fa.get("socios")
    if socios is not None:
        vig = [s for s in socios if s["vigente"]]
        # una persona jurídica no está validada hasta conocer a sus propios socios (beneficiario final, UAF)
        validado = sum(s["pct_capital"] or 0 for s in vig if not s["es_persona_juridica"])
        V.append(var("pct_capital_validado", A5, min(1.0, validado) if vig else 1.0, "fraccion", ["FA"]))
        V.append(var("socios_persona_juridica", A5, sum(1 for s in vig if s["es_persona_juridica"]), "cantidad", ["FA"]))
    else:
        V.append(var("pct_capital_validado", A5, None, "fraccion", ["FA"], "socios_no_disponibles"))
        V.append(var("socios_persona_juridica", A5, None, "cantidad", ["FA"], "socios_no_disponibles"))
    coin = (cr or {}).get("coincidencias") if cr else None
    no_consultadas = (cr or {}).get("no_consultadas") or {}

    def contar(pred, tipos) -> Optional[int]:
        # si alguna búsqueda de estos tipos no se hizo, no hay dato (no es "cero, verificado")
        if coin is None or any(no_consultadas.get(t) for t in tipos):
            return None
        return sum(1 for c in coin if pred(c))
    SAN, SEN = ("sancion_cmf",), ("sentencia_civil", "sentencia_laboral")
    V.append(var("sanciones_socios", A5, contar(lambda c: c["tipo"] == "sancion" and c["exacta"], SAN), "cantidad",
                 ["CR"], "croma_no_consultado_o_parcial"))
    V.append(var("sanciones_posibles", A5, contar(lambda c: c["tipo"] == "sancion" and not c["exacta"], SAN),
                 "cantidad", ["CR"], "croma_no_consultado_o_parcial"))
    V.append(var("sentencias_en_contra", A5, contar(lambda c: c["tipo"] in SEN, SEN), "cantidad", ["CR"],
                 "croma_no_consultado_o_parcial"))
    V.append(var("cobranza_laboral", A5, contar(lambda c: c["tipo"] == "cobranza_laboral", ("cobranza_laboral",)),
                 "cantidad", ["CR"], "croma_no_consultado_o_parcial"))
    vig_emp = fa.get("vigente")
    V.append(var("estatutos_vigentes", A5, None if vig_emp is None else int(vig_emp), "si_no", ["FA"], "fapro_sin_certificado"))
    obs = fa.get("observaciones")
    V.append(var("observaciones_sii", A5, None if obs is None else int("no tiene" not in obs.lower()), "si_no", ["FA"],
                 "fapro_sin_carpeta"))

    # ---- cruces (alimentan los disparadores T1–T3 del paso 4) ----
    # Payku cobra montos brutos (con IVA) y el SII declara netos: se compara Payku / 1,19 con lo declarado
    # (supuesto: ventas afectas a IVA; con ventas exentas el cociente queda bajo).
    pk_bruto, fa_s = pk.get("cobrado_mes"), fa.get("ventas_mes")
    pk_s = {m: v / (1 + IVA) for m, v in pk_bruto.items()} if pk_bruto else None
    comunes = [m for m in n["meses"] if pk_s and fa_s and pk_s.get(m) and fa_s.get(m)]
    V.append(var("x_payku_vs_sii", "cruces",
                 _cociente(sum(pk_s[m] for m in comunes), sum(fa_s[m] for m in comunes)) if comunes else None,
                 "veces", ["PK", "FA"], "falta_payku_o_sii"))
    V.append(var("x_payku_vs_sii_max_mes", "cruces",
                 max(pk_s[m] / fa_s[m] for m in comunes) if comunes else None, "veces", ["PK", "FA"], "falta_payku_o_sii"))
    V.append(var("x_erp_vs_sii", "cruces", x_erp_sii, "veces", ["ERP", "FA"], "falta_erp_o_sii"))
    fa_docs, erp_docs = fa.get("compras_docs"), erp.get("compras_docs")
    if fa_docs and erp_docs is not None:
        ocultas = sum(m for k, m in fa_docs.items() if k not in erp_docs)
        V.append(var("x_compras_sii_vs_erp", "cruces", _cociente(ocultas, sum(fa_docs.values())), "fraccion",
                     ["FA", "ERP"]))
    else:
        V.append(var("x_compras_sii_vs_erp", "cruces", None, "fraccion", ["FA", "ERP"], "falta_erp_o_sii"))
    # 0.5.0. Banco contra el SII: entradas del banco / 1,19 contra lo declarado. normalizar.banco ya sacó los
    # traspasos entre cuentas propias y los préstamos; igual pueden quedar aportes del dueño o devoluciones, y el
    # efectivo que no se deposita no aparece: por eso el rango es más ancho que el de Payku.
    ba_ent = ba.get("entradas_mes")
    comunes_b = [m for m in n["meses"] if ba_ent and fa_s and ba_ent.get(m) and fa_s.get(m)]
    V.append(var("x_banco_vs_sii", "cruces",
                 _cociente(sum(ba_ent[m] for m in comunes_b) / (1 + IVA), sum(fa_s[m] for m in comunes_b))
                 if comunes_b else None, "veces", ["BA", "FA"], "falta_banco_o_sii"))
    V.append(var("x_banco_vs_sii_max_mes", "cruces",
                 max(ba_ent[m] / (1 + IVA) / fa_s[m] for m in comunes_b) if comunes_b else None, "veces",
                 ["BA", "FA"], "falta_banco_o_sii"))
    # Lo que Payku dice que depositó tiene que llegar como abono de Payku a la cuenta conectada.
    dep, abonos = pk.get("depositado_mes"), ba.get("payku_mes")
    comunes_d = [m for m in n["meses"] if dep and abonos is not None and dep.get(m)]
    V.append(var("x_payku_llega_al_banco", "cruces",
                 _cociente(sum(abonos.get(m, 0) for m in comunes_d), sum(dep[m] for m in comunes_d))
                 if comunes_d else None, "veces", ["PK", "BA"], "falta_payku_o_banco"))

    # ---- coherencia con el SII (0.5.0, puntúa en flujo de caja) ----
    # Fracción de los cruces con el SII que calzan. Antes los cruces solo restaban (T1–T3); ahora calzar suma.
    val = {x["codigo"]: x["valor"] for x in V}
    chequeos: List[Tuple[str, bool]] = []
    if val["x_payku_vs_sii"] is not None:
        chequeos.append(("PK", val["x_payku_vs_sii"] <= u_coh["payku_max"]))
    if val["x_erp_vs_sii"] is not None:
        chequeos.append(("ERP", u_coh["erp_min"] <= val["x_erp_vs_sii"] <= u_coh["erp_max"]))
    if val["x_compras_sii_vs_erp"] is not None:
        chequeos.append(("ERP", val["x_compras_sii_vs_erp"] <= u_coh["compras_max"]))
    if val["x_banco_vs_sii"] is not None:
        chequeos.append(("BA", u_coh["banco_min"] <= val["x_banco_vs_sii"] <= u_coh["banco_max"]))
    usadas = [f for f in ("PK", "ERP", "BA") if any(c == f for c, _ in chequeos)]
    V.append(var("coherencia_con_sii", A1, sum(p for _, p in chequeos) / len(chequeos) if chequeos else None,
                 "fraccion", (usadas or ["PK", "ERP", "BA"]) + ["FA"], "sin_fuentes_para_cruzar_con_el_sii",
                 calidad=DERIVADO if "ERP" in usadas else VERIFICADO))
    V[-1]["chequeos"] = len(chequeos)

    # ---- calidad del dato ----
    estados = n["estados"]
    V.append(var("meses_con_datos", "calidad", n["meses_con_datos"], "meses", ["PK", "FA", "ERP"], calidad=DERIVADO))
    V.append(var("fuentes_conectadas", "calidad", sum(1 for f in FUENTES_EXTERNAS if estados.get(f) == "conectada"),
                 "cantidad", list(FUENTES_EXTERNAS), calidad=DERIVADO))
    V.append(var("saldos_conciliados", "calidad", erp.get("saldos_conciliados"), "fraccion", ["ERP"], "erp_sin_cuentas"))
    V.append(var("pct_documentos_sin_costo", "calidad", erp.get("pct_ventas_sin_costo"), "fraccion", ["ERP"],
                 "erp_no_conectado"))
    marcar_faltas(V, estados)
    return V
