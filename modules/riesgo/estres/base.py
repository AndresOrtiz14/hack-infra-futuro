"""Generador común de los 500 sets de estrés de V6 (modelo 0.5.2, e6bf4a1). Los agentes lo usan sin modificarlo.

    import base
    base.limpiar("P01", "a")
    r = base.nuevo_set("P01", "a", 1, "heladeria-sur", rubro="restaurante", estacional="heladeria", monto_rel=1.5)
    base.escribir_meta(r, complejidad="baja", descripcion="...", fenomenos=["estacionalidad"], senales_esperadas=[],
                       gemelo=None)

Escribe las 7 fuentes (dec, kyc, erp, pk, fa, cr, ba) con la forma exacta que lee `armar_expediente` con mocks, más
`pyme.json` y `meta.json`. Misma entrada, mismos bytes. Detalle de las perillas en README.md.
"""
from __future__ import annotations

import hashlib
import json
import os
import random
import shutil
import sys
from datetime import date, timedelta
from typing import Any, Callable, Dict, List, Optional

AQUI = os.path.dirname(os.path.abspath(__file__))
if AQUI not in sys.path:
    sys.path.insert(0, AQUI)
from modelo_v6 import riesgo, RESULTADOS, COPIA  # noqa: E402,F401
from riesgo.obtencion.fapro import _tiene_datos  # noqa: E402
from riesgo.obtencion.fuente import CONECTADA, VACIA, FALLIDA  # noqa: E402
import verdad  # noqa: E402

DATOS = os.path.join(RESULTADOS, "datos")
CORTE = date(2026, 12, 6)
OBTENIDO_EN = "2026-12-06T11:00:00+00:00"
ACEPTADO_EN = "2026-12-06T08:00:00-03:00"
TODOS = [(2025, 11), (2025, 12)] + [(2026, m) for m in range(1, 12)]
MESES = [f"{a}-{m:02d}" for a, m in TODOS]
FUENTES = ["DEC", "KYC", "ERP", "PK", "FA", "CR", "BA"]
MODELO_OBJETIVO = "0.5.2 e6bf4a1"
LOTES = "abcde"
MEZCLA = {"a": ["baja"] * 5, "b": ["baja"] * 5, "c": ["media"] * 5, "d": ["media"] * 4 + ["alta"], "e": ["alta"] * 5}

DEFECTOS = {
    "fuente_ausente", "fuente_vacia", "fuente_fallida", "fuente_escondida", "sin_monto", "consentimiento",
    "parte_vacia", "historia_corta", "hueco_meses", "ventana_desalineada", "fecha_fuera_de_corte", "formato_monto",
    "formato_fecha", "tipo_invalido", "json_invalido", "forma_produccion", "doble_conteo", "duplicado",
    "estado_desconocido", "monto_cero_o_negativo", "valor_imposible", "valor_implausible", "identidad_inconsistente",
    "moneda", "entrevista_invalida", "volumen"}
AVISOS = {"bloquear", "advertir", "informar", "ninguno"}
SENALES = {f"T{i}" for i in range(1, 14)} | {"G1", "G2", "G3", "no_cubre_cuota", "capacidad_sin_verificar",
                                             "ventas_en_caida"}

ESTACIONAL = {
    "plano": [1.0] * 12,
    "comercio": [0.92, 0.9, 0.97, 1.0, 1.0, 0.98, 1.02, 0.98, 1.12, 1.0, 1.03, 1.2],
    "heladeria": [1.9, 1.7, 1.2, 0.8, 0.5, 0.4, 0.4, 0.45, 0.6, 0.9, 1.3, 1.85],
    "jugueteria": [0.6, 0.55, 0.6, 0.7, 0.75, 0.7, 0.8, 1.5, 0.8, 0.85, 1.15, 3.0],
    "cosecha": [1.4, 2.0, 2.2, 1.6, 0.8, 0.5, 0.4, 0.4, 0.5, 0.6, 0.8, 0.8],
    "turismo": [2.0, 2.1, 1.0, 0.7, 0.5, 0.5, 1.1, 0.8, 0.8, 0.7, 0.8, 1.0],
    "uniformes": [1.2, 3.0, 2.6, 0.7, 0.5, 0.5, 0.6, 0.6, 0.6, 0.6, 0.5, 0.6],
}
RUBROS = {  # actividad SII, compras, gastos variables, ruido, fracción con factura, fracción por Payku
    "comercio": ("471100", "VENTA AL POR MENOR EN COMERCIOS", 0.52, 0.28, 0.06, 0.25, 0.55),
    "almacen": ("471100", "VENTA AL POR MENOR EN COMERCIOS DE ALIMENTOS", 0.70, 0.17, 0.05, 0.10, 0.45),
    "panaderia": ("107100", "ELABORACION DE PRODUCTOS DE PANADERIA", 0.45, 0.30, 0.06, 0.10, 0.50),
    "ferreteria": ("475200", "VENTA AL POR MENOR DE ARTICULOS DE FERRETERIA", 0.63, 0.20, 0.08, 0.35, 0.55),
    "restaurante": ("561000", "ACTIVIDADES DE RESTAURANTES", 0.36, 0.42, 0.10, 0.05, 0.65),
    "servicios_ti": ("620200", "ACTIVIDADES DE CONSULTORIA DE INFORMATICA", 0.12, 0.58, 0.12, 0.90, 0.30),
    "construccion": ("433000", "TERMINACION Y ACABADO DE EDIFICIOS", 0.55, 0.25, 0.18, 0.85, 0.20),
}
DEFECTO = {
    "semilla": None, "rubro": "comercio", "razon_social": None, "ventas": 9_000_000, "tendencia": 0.06,
    "estacional": "comercio", "ruido": None, "n_meses": 13, "caida_trimestre": 1.0, "compras": None, "costo": None,
    "gastos": None, "gastos_fijos": 0, "share_factura": None, "clientes": (0.32, 0.26, 0.22, 0.20), "dias_cobro": 30,
    "pk_share": None, "n_transacciones": None, "efectivo": 0.3, "declarado_factor": 1.0,
    "deuda": None, "deuda_rel": None, "cuota": 0, "cuota_rel": None, "declara_cuota": 1.0,
    "monto": None, "monto_rel": None, "plazo": 24, "destino": "capital_de_trabajo", "garantia": None,
    "kyc_ok": True, "socio_sancionado": False, "socios": None, "sentencias": 0, "prob_atraso": 0.0,
    "erp_omite_compras": False, "tgr_deuda": 0, "tgr_convenio": None, "cedido": 0.0, "nc_ventas": 0.012,
    "reclamadas": 0.0, "inicio_actividades": None, "tramo_sii": 5, "observaciones_sii": "No tiene observaciones.",
    "saldo_banco": None, "saldo_rel": None, "caja_efectivo": 500_000, "eventos": (), "banco_extra": (),
    "payku_no_llega": 0.0, "conceptos": None, "conducta": None, "futuro": None,
}
RANGOS = {
    "ventas": (1, 5e9), "tendencia": (-0.9, 3), "ruido": (0, 1), "n_meses": (1, 13), "caida_trimestre": (0, 3),
    "compras": (0, 3), "costo": (0, 3), "gastos": (0, 3), "gastos_fijos": (0, 1e10), "share_factura": (0, 1),
    "dias_cobro": (0, 400), "pk_share": (0, 1), "n_transacciones": (1, 20000), "efectivo": (0, 1),
    "cuota": (0, 1e10), "cuota_rel": (0, 10), "declara_cuota": (0, 2), "plazo": (1, 360), "prob_atraso": (0, 1),
    "tgr_deuda": (0, 1e10), "cedido": (0, 1), "nc_ventas": (0, 1), "reclamadas": (0, 1), "tramo_sii": (1, 13),
    "saldo_banco": (-1e10, 1e11), "saldo_rel": (-10, 100), "caja_efectivo": (0, 1e10), "payku_no_llega": (0, 1),
    "monto": (0, 1e12), "monto_rel": (0, 1000), "deuda": (0, 1e12), "deuda_rel": (0, 1000), "sentencias": (0, 20),
}
CONCEPTOS = {"compras": "compras", "remuneraciones": "remuneraciones", "arriendo": "arriendo",
             "servicios": "servicios basicos", "fijos": "gastos fijos", "impuestos": "iva y ppm",
             "pasarela": "comision pasarela", "factoring": "descuento factoring", "retiro": "retiro socio",
             "tgr": "convenio tgr", "cuota": "cuota credito vigente"}
EXTRA = {  # tipo: (signo, glosa banco, concepto ERP)
    "desembolso": (1, "DESEMBOLSO CREDITO COMERCIAL", "prestamo recibido"),
    "cuota_oculta": (-1, "PAGO CUOTA PRESTAMO", "cuota prestamo"),
    "aporte_socio": (1, "TRANSFERENCIA RECIBIDA", "aporte socio"),
    "devolucion_socio": (-1, "TRANSFERENCIA A SOCIO", "devolucion aporte socio"),
    "traspaso_propio": (1, "TRASPASO DE CUENTA PROPIA", "traspaso entre cuentas"),
    "ingreso_otro": (1, "TRANSFERENCIA RECIBIDA", "otros ingresos"),
    "egreso_otro": (-1, "PAGO VARIOS", "otros egresos"),
}
FUTURO = {"tendencia", "volatilidad", "recesion", "pierde_cliente", "eventos", "nivel_factor"}
PROVEEDORES = [(79111222, "PROVEEDOR UNO SPA", 0.45), (79333444, "PROVEEDOR DOS LTDA", 0.25),
               (79555666, "PROVEEDOR TRES SPA", 0.18), (79777888, "PROVEEDOR CUATRO LTDA", 0.12)]


# ---------- utilidades ----------

def dv(n: int) -> str:
    s, m = 0, 2
    for d in reversed(str(int(n))):
        s += int(d) * m
        m = 2 if m == 7 else m + 1
    r = 11 - s % 11
    return "0" if r == 11 else "K" if r == 10 else str(r)


def rut(n: int) -> str:
    return f"{int(n)}-{dv(n)}"


def _env(datos: Dict[str, Any], *, estado: str = CONECTADA, desde=None, hasta=None, partes=None, motivo=None):
    return {"estado": estado, "motivo": motivo, "obtenido_en": OBTENIDO_EN, "periodo": {"desde": desde, "hasta": hasta},
            "partes": partes or {}, "mock": True, "crudo": datos}


def _ok(data):
    return {"status": "success", "code": 1, "data": data, "message": "Ejecución correcta"}


def _guardar(ruta: str, datos: Any) -> None:
    with open(ruta, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))


def _dias(a: int, m: int) -> int:
    return (date(a + (m == 12), m % 12 + 1, 1) - date(a, m, 1)).days


def _mes_rel(i: int):
    """Índice en TODOS (puede ser negativo) -> (año, mes)."""
    t = 2025 * 12 + 10 + i
    return t // 12, t % 12 + 1


FAMILIAS = [f"G{k:02d}" for k in range(1, 11)] + [f"P{k:02d}" for k in range(1, 11)]


def seccion(familia: str) -> str:
    return {"G": "guardrail", "P": "precision", "B": "bases"}[familia[0]]


def indice(familia: str, lote: str, n: int) -> int:
    assert familia in FAMILIAS, familia
    assert lote in LOTES and 1 <= n <= 9, (lote, n)
    return 1000 * (FAMILIAS.index(familia) + 1) + 10 * (LOTES.index(lote) + 1) + n


def carpeta_familia(familia: str) -> str:
    return os.path.join(DATOS, seccion(familia), familia)


# ---------- generador ----------

def _resolver(perillas: Dict[str, Any]) -> Dict[str, Any]:
    malas = set(perillas) - set(DEFECTO)
    if malas:
        raise ValueError(f"perillas desconocidas: {sorted(malas)}")
    p = dict(DEFECTO, **perillas)
    if p["rubro"] not in RUBROS:
        raise ValueError(f"rubro desconocido {p['rubro']!r}; usa {sorted(RUBROS)}")
    _, _, c, g, r, sf, pk = RUBROS[p["rubro"]]
    for k, v in (("compras", c), ("gastos", g), ("ruido", r), ("share_factura", sf), ("pk_share", pk)):
        if p[k] is None:
            p[k] = v
    if p["costo"] is None:
        p["costo"] = min(0.97, p["compras"] + 0.03)
    for rel, absk in (("deuda_rel", "deuda"), ("cuota_rel", "cuota"), ("monto_rel", "monto"), ("saldo_rel", "saldo_banco")):
        if p[rel] is not None:
            if perillas.get(absk) is not None:
                raise ValueError(f"usa {rel} o {absk}, no ambas")
            p[absk] = int(round(p[rel] * p["ventas"], -3))
    if p["monto"] is None:
        p["monto"] = int(round(p["ventas"] * 1.1, -5))
    if p["saldo_banco"] is None:
        p["saldo_banco"] = int(round(p["ventas"] * 0.8, -3))
    if p["deuda"] is None:
        p["deuda"] = int(p["cuota"] * 24)
    for k, (lo, hi) in RANGOS.items():
        v = p[k]
        if v is not None and not (isinstance(v, (int, float)) and lo <= v <= hi):
            raise ValueError(f"{k}={v!r} fuera de rango [{lo}, {hi}]")
    est = p["estacional"]
    if isinstance(est, str):
        if est not in ESTACIONAL:
            raise ValueError(f"estacional {est!r}; usa {sorted(ESTACIONAL)} o 12 factores")
        est = ESTACIONAL[est]
    if len(est) != 12 or min(est) <= 0:
        raise ValueError("estacional: 12 factores positivos (enero a diciembre)")
    media = sum(est) / 12
    p["estacional"] = [x / media for x in est]
    if abs(sum(p["clientes"]) - 1) > 0.02 or not p["clientes"]:
        raise ValueError("clientes: participaciones que suman 1")
    if p["destino"] not in ("capital_de_trabajo", "inversion", "refinanciar"):
        raise ValueError("destino: capital_de_trabajo | inversion | refinanciar")
    fut = p["futuro"] or {}
    if set(fut) - FUTURO:
        raise ValueError(f"futuro: llaves válidas {sorted(FUTURO)}")
    for ev in p["eventos"]:
        if ev.get("mes") not in MESES or not isinstance(ev.get("monto"), (int, float)):
            raise ValueError(f"evento inválido {ev}: {{mes: 'AAAA-MM', monto: ±CLP, glosa, fuentes, factura}}")
    for ex in p["banco_extra"]:
        if ex.get("tipo") not in EXTRA or not ex.get("monto", 0) > 0:
            raise ValueError(f"banco_extra inválido {ex}: tipos {sorted(EXTRA)}, monto > 0")
        if ex["tipo"] != "cuota_oculta" and ex.get("mes") not in MESES:
            raise ValueError(f"banco_extra {ex['tipo']} necesita mes 'AAAA-MM'")
    df = p["declarado_factor"]
    if isinstance(df, (int, float)):
        p["_factor"] = [float(df)] * 13
    elif isinstance(df, dict):
        p["_factor"] = [float(df.get(m, 1.0)) for m in MESES]
    else:
        if len(df) != 13:
            raise ValueError("declarado_factor: número, {AAAA-MM: f} o 13 valores")
        p["_factor"] = [float(x) for x in df]
    return p


def generar_pyme(destino: str, slug: str, indice_: int, **perillas) -> Dict[str, Any]:
    """Escribe una pyme completa en `destino/` (las 7 fuentes + pyme.json). Devuelve {carpeta, pyme, economia, perillas}."""
    p = _resolver(perillas)
    sem = str(p["semilla"] if p["semilla"] is not None else indice_)
    rut_n = 76_000_000 + 97 * indice_
    rut_p = rut(rut_n)
    rz = p["razon_social"] or (slug.upper().replace("-", " ").replace("_", " ") + " SPA")
    n = p["n_meses"]
    ini = 13 - n
    meses_idx = list(range(ini, 13))
    cod, glosa_act = RUBROS[p["rubro"]][:2]
    sf, est = p["share_factura"], p["estacional"]
    con = dict(CONCEPTOS, **(p["conceptos"] or {}))
    lag = max(0, round(p["dias_cobro"] / 30))
    os.makedirs(destino, exist_ok=True)

    def real(i: int) -> int:
        if i < ini and n < 13:
            return 0
        a, m = _mes_rel(i)
        nivel = p["ventas"] * (1 + p["tendencia"] * i / 12)
        if (a, m) in ((2026, 9), (2026, 10), (2026, 11)):
            nivel *= p["caida_trimestre"]
        z = random.Random(f"{sem}:ventas:{a}-{m:02d}").gauss(0, 1)
        return int(round(max(0.0, nivel * est[m - 1] * max(0.05, 1 + p["ruido"] * z))))

    ventas = {i: real(i) for i in range(ini - lag - 1, 13)}
    oculta_fut = sum(x["monto"] for x in p["banco_extra"] if x["tipo"] == "cuota_oculta" and not x.get("hasta"))
    conv = p["tgr_convenio"] or {}
    cuota_tgr = float(conv.get("cuota") or 0)
    cuota_nueva = verdad.cuota_francesa(p["monto"], p["plazo"])
    decl_cuota = None if p["declara_cuota"] is None else int(round(p["cuota"] * p["declara_cuota"]))
    factores_hist = [p["_factor"][i] for i in meses_idx[-12:]]
    sancionado = p["socio_sancionado"] or any(s.get("sancionado") for s in (p["socios"] or []))
    conducta = {"perfil": "normal", "prob_atraso": p["prob_atraso"], "socio_sancionado": bool(sancionado),
                "sentencias": int(p["sentencias"]), "subdeclara": sum(factores_hist) / len(factores_hist) < 0.9,
                "tgr_sin_convenio": p["tgr_deuda"] > 0, "convenio_tgr_atrasado": bool(conv.get("atrasado")),
                "omite_compras": bool(p["erp_omite_compras"]), "payku_no_llega": p["payku_no_llega"] > 0.05}
    conducta.update(p["conducta"] or {})
    e = {"share_factura": sf, "pk_share": p["pk_share"], "compras": p["compras"], "gastos": p["gastos"],
         "gastos_fijos": float(p["gastos_fijos"]), "cedido": p["cedido"], "payku_no_llega": p["payku_no_llega"],
         "convenio_tgr_cuota": cuota_tgr, "tendencia": p["tendencia"], "ruido": p["ruido"], "estacional": est,
         "nivel_final": p["ventas"] * (1 + p["tendencia"]) * p["caida_trimestre"], "lag_cobro": lag,
         "ventas_reales": {MESES[i]: ventas[i] for i in meses_idx}, "meses": [MESES[i] for i in meses_idx],
         "declarado_factor_futuro": p["_factor"][12], "clientes": list(p["clientes"]),
         "servicio": {"declarado": decl_cuota or 0, "real": p["cuota"] + oculta_fut, "oculto": oculta_fut},
         "credito": {"monto": p["monto"], "plazo": p["plazo"], "cuota": cuota_nueva, "destino": p["destino"]},
         "caja_inicial": p["saldo_banco"] + p["caja_efectivo"], "futuro": p["futuro"] or {}, "conducta": conducta,
         "caida_trimestre": p["caida_trimestre"], "rubro": p["rubro"], "ventas_base": p["ventas"]}

    # ---- por mes: partidas, Payku, FA, ERP, banco ----
    clientes = [(78_100_000 + 11_111 * k, f"CLIENTE {k + 1} SPA", s) for k, s in enumerate(p["clientes"])]
    total_mes_pk = {}
    for i in meses_idx:
        pr = verdad.partidas_mes(e, ventas[i], sf * ventas[i - lag], p["_factor"][i] * ventas[i])
        total_mes_pk[i] = pr["pk_bruto"]
    suma_pk = sum(total_mes_pk.values()) or 1
    trans, concil, resumen, docs_compra, boletas = [], [], [], [], {}
    erp_docs, erp_pagos, erp_movs, ba_movs = [], [], [], []
    tid, folio, did, pid, kb = 600000 + indice_ * 100000, 9000, 0, 0, 0

    def mov_ba(fecha, monto, desc, tipo="transfer", holder=None, nombre=None, saliente=False):
        nonlocal kb
        kb += 1
        cuenta = {"holder_id": holder, "holder_name": nombre, "number": "****0000", "institution": None} if holder else None
        ba_movs.append({"id": f"mov_{indice_}_{kb}", "object": "movement", "amount": int(monto), "currency": "CLP",
                        "description": desc, "post_date": f"{fecha}T00:00:00.000Z", "transaction_date": fecha,
                        "type": tipo, "pending": False, "comment": None, "document_number": None,
                        "reference_id": None, "transfer_id": None,
                        "sender_account": None if saliente else cuenta, "recipient_account": cuenta if saliente else None})

    def mov_erp(fecha, monto, concepto):
        erp_movs.append({"cuenta": "banco", "fecha": fecha, "monto": int(monto), "concepto": concepto, "referencia": None})

    for i in meses_idx:
        a, m = _mes_rel(i)
        mes, f28 = f"{a}-{m:02d}", f"{a}-{m:02d}-28"
        v = ventas[i]
        dn = int(round(p["_factor"][i] * v))
        pr = verdad.partidas_mes(e, v, sf * ventas[i - lag], dn)
        rnd = random.Random(f"{sem}:pk:{mes}")
        contado, cobranza = int(round(pr["contado"])), int(round(pr["cobranza"]))
        pk_int = min(int(round(pr["pk_bruto"])), contado + cobranza)
        # Payku: transacciones exitosas que suman exactamente pk_int
        if p["n_transacciones"]:
            n_tx = max(1, round(p["n_transacciones"] * total_mes_pk[i] / suma_pk))
        else:
            n_tx = 40
        n_tx = min(n_tx, max(1, pk_int // 100)) if pk_int > 0 else 0
        pesos = [rnd.uniform(0.5, 1.5) for _ in range(n_tx)]
        sp = sum(pesos) or 1
        montos = [int(pk_int * w / sp) for w in pesos]
        if montos:
            montos[-1] += pk_int - sum(montos)
        semanas = [0, 0, 0, 0]
        for k, monto in enumerate(montos):
            tid += 1
            dia = rnd.randint(1, _dias(a, m))
            trans.append({"id": str(tid), "status": "success",
                          "created_at": f"{mes}-{dia:02d} {rnd.randint(8, 20):02d}:{rnd.randint(0, 59):02d}:00",
                          "amount": monto, "order": str(tid), "subject": "Pedido",
                          "payment": {"media": rnd.choice(["Webpay", "Webpay", "Mach", "Transferencia"]),
                                      "deposit_date": f"{mes}-{min(28, 7 * (k % 4) + 7):02d}", "currency": "CLP"},
                          "nullify": None, "gateway_response": {"status": "success"}})
            semanas[k % 4] += monto
        for k in range(round(n_tx * 0.04)):  # rechazadas (3 %) y anuladas (1 %): no suman
            tid += 1
            anulada = k % 4 == 3
            trans.append({"id": str(tid), "status": "success" if anulada else "rejected",
                          "created_at": f"{mes}-{rnd.randint(1, 28):02d} 12:00:00", "amount": rnd.randint(5, 80) * 1000,
                          "order": str(tid), "subject": "Pedido", "payment": {"media": "Webpay", "currency": "CLP"},
                          "nullify": {"status": "complete"} if anulada else None,
                          "gateway_response": {"status": "success" if anulada else "rejected"}})
        fee_tot = desvio = 0
        for w, bruto in enumerate(semanas):
            if not bruto:
                continue
            fee = int(round(bruto * verdad.COMISION_PAYKU))
            dep = bruto - fee
            llega = int(round(dep * (1 - p["payku_no_llega"])))
            fee_tot += fee
            desvio += dep - llega
            fd = f"{mes}-{7 * w + 7:02d}"
            concil.append({"id": f"C{a}{m:02d}{w}", "created_at": f"{fd} 10:00:00", "amount_available": 0,
                           "amount_deposit": dep, "status": "paid_out", "destiny": "bank", "currency": "CLP",
                           "wallet": None, "transaction": [{"transaction_id": f"agrupado-{a}{m:02d}{w}", "order": "varios",
                                                            "amount": str(bruto), "fee": str(fee), "amount_deposit": dep,
                                                            "deposit_date": fd, "media": "Webpay"}]})
            if llega:
                mov_ba(fd, llega, "ABONO PAYKU SPA", holder="76.111.444-K", nombre="PAYKU SPA")
        resto = contado + cobranza - pk_int
        efe = int(round(resto * p["efectivo"]))
        if efe:
            mov_ba(f"{mes}-14", efe, "DEPOSITO EN EFECTIVO", tipo="deposit")
        if resto - efe:
            mov_ba(f28, resto - efe, "TRANSFERENCIA DE CLIENTES", holder="76.000.000-0", nombre="VARIOS CLIENTES")
        mov_erp(f28, contado, "ventas del mes")
        if cobranza:
            mov_erp(f28, cobranza, "cobranza clientes")
        g = pr["gastos_variables"]
        rem, arr = int(round(g * 0.6)), int(round(g * 0.28))
        egresos = [("compras", int(round(pr["compras"]))), ("remuneraciones", rem), ("arriendo", arr),
                   ("servicios", int(round(g)) - rem - arr), ("fijos", int(round(pr["gastos_fijos"]))),
                   ("impuestos", int(round(pr["impuestos"]))), ("pasarela", fee_tot),
                   ("factoring", int(round(pr["comision_factoring"]))), ("tgr", int(round(pr["convenio_tgr"]))),
                   ("cuota", int(p["cuota"]))]
        for clave, monto in egresos:
            if monto > 0:
                mov_erp(f28, -monto, con[clave])
                mov_ba(f28, -monto, con[clave].upper(), tipo="other")
        if desvio:
            mov_erp(f28, -desvio, con["retiro"])
        for ev in p["eventos"]:
            if ev["mes"] == mes:
                fuentes_ev = ev.get("fuentes") or ["ERP", "BA"]
                gl = ev.get("glosa") or ("ingreso extraordinario" if ev["monto"] > 0 else "egreso extraordinario")
                if "ERP" in fuentes_ev:
                    mov_erp(f"{mes}-20", ev["monto"], gl)
                if "BA" in fuentes_ev:
                    mov_ba(f"{mes}-20", ev["monto"], gl.upper(), tipo="other")
        for ex in p["banco_extra"]:
            signo, glosa_b, concepto = EXTRA[ex["tipo"]]
            if ex["tipo"] == "cuota_oculta":
                if mes < (ex.get("desde") or MESES[0]) or (ex.get("hasta") and mes > ex["hasta"]):
                    continue
            elif ex["mes"] != mes:
                continue
            holder = nombre = None
            if ex["tipo"] in ("aporte_socio", "devolucion_socio"):
                holder, nombre = rut(12_000_000 + 13 * indice_), "SOCIA UNO SINTETICO"
            elif ex["tipo"] == "traspaso_propio":
                holder, nombre = rut_p, rz
            mov_ba(f"{mes}-15", signo * ex["monto"], ex.get("glosa") or glosa_b, holder=holder, nombre=nombre,
                   saliente=signo < 0)
            if ex.get("en_erp"):
                mov_erp(f"{mes}-15", signo * ex["monto"], ex.get("concepto_erp") or concepto)
        # SII: facturas en el resumen, boletas aparte; compras con documentos
        fact = min(int(round(sf * v)), dn)
        extra_fact = sum(int(round(ev["monto"] / 1.19)) for ev in p["eventos"]
                         if ev["mes"] == mes and ev.get("factura") and ev["monto"] > 0)
        compras_neto = int(round(p["compras"] * v))
        resumen.append({"rut": rut_p, "company_id": "77", "operacion": "VENTA", "periodo": f"{a}{m:02d}",
                        "monto_neto": str(fact + extra_fact), "monto_exento": "0", "total_neto": str(fact + extra_fact)})
        resumen.append({"rut": rut_p, "company_id": "77", "operacion": "COMPRA", "periodo": f"{a}{m:02d}",
                        "monto_neto": str(compras_neto), "monto_exento": "0", "total_neto": str(compras_neto)})
        nb = dn - fact
        boletas[f"boletas_{a}{m:02d}"] = _ok([{"operacion": "VENTA", "estado": "REGISTRO", "dcv_codigo": 3400000000 + m,
                                               "periodo": a * 100 + m, "tipo_documento": 39,
                                               "nombre_tipo_documento": "Total Oper. del mes Boleta Electr.",
                                               "total_documentos": max(0, nb // 7000), "monto_exento": 0,
                                               "monto_neto": nb, "iva_recuperable": round(nb * 0.19), "iva_uso_comun": 0,
                                               "iva_no_recuperable": 0, "monto_total": round(nb * 1.19)}])
        rnd_d = random.Random(f"{sem}:docs:{mes}")
        for rut_pr, nombre_p, share in PROVEEDORES:
            for k in range(2):
                folio += 1
                neto = int(compras_neto * share / 2)
                dia = 5 + 12 * k
                docs_compra.append({"folio": str(folio), "fecha_documento": f"{mes}-{dia:02d}",
                                    "fecha_recepcion_sii": f"{mes}-{dia:02d}", "tipo_documento": "33",
                                    "rut_emisor": str(rut_pr), "dv_emisor": dv(rut_pr), "rut_deudor": str(rut_n),
                                    "dv_deudor": dv(rut_n), "razon_social_emisor": nombre_p,
                                    "monto_total_factura": str(round(neto * 1.19)), "fecha_de_reclamo": None,
                                    "evento_receptor": "Recibo otorgado por el receptor", "estado_cesion": "0",
                                    "rut_cesionario": None, "notas_debito_asociadas": []})
                atrasado = rnd_d.random() < p["prob_atraso"]
                ajuste = rnd_d.randint(-5, 5)
                if p["erp_omite_compras"] and share >= 0.25 and k == 1:
                    continue
                did += 1
                fecha = date(a, m, dia)
                venc = fecha + timedelta(days=30)
                erp_docs.append({"id": f"D{did}", "tipo": "compra", "contraparte": f"P-{rut_pr}",
                                 "fecha": fecha.isoformat(), "neto": neto, "impuesto": round(neto * 0.19),
                                 "total": round(neto * 1.19), "estado": "pagado", "vencimiento": venc.isoformat(),
                                 "numero_fiscal": str(folio)})
                pago = venc + timedelta(days=42 if atrasado else ajuste)
                if pago < CORTE:
                    pid += 1
                    erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"P-{rut_pr}",
                                      "fecha": pago.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                      "cuenta": "banco"})
        for w in range(4):
            did += 1
            neto = (1 - sf) * v / 4
            erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": "C-boletas", "fecha": f"{mes}-{7 * w + 7:02d}",
                             "neto": round(neto), "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                             "estado": "pagado", "vencimiento": None, "numero_fiscal": None,
                             "costo": round(neto * p["costo"])})
        for rut_c, nombre_c, share in clientes:
            did += 1
            neto = sf * v * share
            fecha = date(a, m, 10)
            erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": f"C-{rut_c}", "fecha": fecha.isoformat(),
                             "neto": round(neto), "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                             "estado": "pagado", "vencimiento": (fecha + timedelta(days=30)).isoformat(),
                             "numero_fiscal": None, "costo": round(neto * p["costo"])})
            cobro = fecha + timedelta(days=int(p["dias_cobro"]) + rnd_d.randint(-3, 3))
            if cobro < CORTE and neto > 0:
                pid += 1
                erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"C-{rut_c}",
                                  "fecha": cobro.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                  "cuenta": "banco"})

    desde, hasta = f"{MESES[ini]}-01", "2026-11-30"
    inicio = p["inicio_actividades"] or ("2018-05-01" if n == 13 else desde)
    # ---- DEC y KYC ----
    dec = {"rubro": p["rubro"], "deuda_financiera": p["deuda"], "monto_solicitado": p["monto"],
           "plazo_meses": p["plazo"], "destino_fondos": p["destino"]}
    if decl_cuota is not None:
        dec["cuotas_vigentes_mes"] = decl_cuota
    if p["garantia"]:
        dec["garantia_valor"] = p["garantia"].get("valor")
        dec["garantia_tipo"] = p["garantia"].get("tipo")
    _guardar(os.path.join(destino, "dec.json"), _env(dec))
    rep_n = 15_000_000 + 7 * indice_
    rep_nombre = f"REPRESENTANTE SINTETICO {indice_}"
    _guardar(os.path.join(destino, "kyc.json"), _env({"kyc_ok": p["kyc_ok"],
                                                      "verificado_en": "2026-12-05" if p["kyc_ok"] else None,
                                                      "representante": {"rut": rut(rep_n), "nombre": rep_nombre}}))
    _guardar(os.path.join(destino, "pk.json"), _env({"transacciones": trans, "conciliaciones": concil},
                                                    desde=desde, hasta=hasta))
    # ---- FA ----
    ult = meses_idx[-12:]
    venta_anual = sum(int(round(p["_factor"][i] * ventas[i])) for i in ult)
    fact_anual = sum(min(int(round(sf * ventas[i])), int(round(p["_factor"][i] * ventas[i]))) for i in ult)
    compras_tot = sum(int(r["total_neto"]) for r in resumen if r["operacion"] == "COMPRA")
    if p["socios"]:
        socios = [(12_000_000 + 13 * indice_ + k if not s.get("juridica") else 77_900_000 + 7 * indice_ + k,
                   s["nombre"], float(s["pct"]), bool(s.get("juridica")), bool(s.get("sancionado")))
                  for k, s in enumerate(p["socios"])]
    else:
        socios = [(12_000_000 + 13 * indice_, "SOCIA UNO SINTETICO", 60.0, False, False),
                  (12_000_000 + 13 * indice_ + 1, "SOCIO DOS SINTETICO", 40.0, False, False)]
        if p["socio_sancionado"]:
            socios = [(socios[0][0], socios[0][1], 55.0, False, False), (socios[1][0], socios[1][1], 30.0, False, False),
                      (77_900_000 + 7 * indice_, f"INVERSIONES SANCIONADAS {indice_} SPA", 15.0, True, True)]

    def socio_fa(r_, nombre, pct, jur):
        partes_n = nombre.split()
        return {"rut_socio": str(r_), "dv_socio": dv(r_), "razon_social": nombre if jur else None,
                "nombres_socio": None if jur else " ".join(partes_n[:-2]) or partes_n[0],
                "apellido_paterno_socio": None if jur else partes_n[-2] if len(partes_n) > 2 else partes_n[-1],
                "apellido_materno_socio": None if jur else partes_n[-1],
                "porcentaje_capital": f"{pct:.3f}", "porcentaje_utilidad": f"{pct:.3f}", "vigente": "1",
                "fecha_incorporacion_socio": inicio[:10], "fecha_termino_socio": None}

    tgr_lista = [{"folio": "TGR-1", "total": str(int(p["tgr_deuda"])), "has_tgr_agreement": False}] if p["tgr_deuda"] else []
    convenios = []
    if conv:
        tgr_lista.append({"folio": "TGR-2", "total": str(int(conv.get("total") or 0)), "has_tgr_agreement": True})
        convenios.append({"folio": "CONV-1", "total": str(int(conv.get("total") or 0)),
                          "installment": str(int(cuota_tgr)), "overdue_count": int(conv.get("cuotas_atrasadas") or
                                                                                  (2 if conv.get("atrasado") else 0))})
    fa = {
        "estado": {"status": "success", "data": {"conectada": True}}, "enrolada_ahora": False,
        "perfil": _ok({"company": {"authentication": "password", "business_name": rz, "connected": 1, "es_mipyme": "1",
                                   "rut": rut_p, "start_activities_date": f"{inicio} 00:00:00", "has_taxfolder": True}}),
        "certificado": {"status": "success", "code": "1", "data": {"estado": "VIGENTE", "certificado_vigencia": "<pdf>",
                                                                   "estatutos_actualizados": "<pdf>"}},
        "categoria": {"status": "success", "data": {"categoria": "Pequeña Empresa", "tramo": p["tramo_sii"],
                                                    "tramo_label": f"Tramo {p['tramo_sii']}", "tiene_datos": True,
                                                    "venta_clp": venta_anual, "venta_uf": round(venta_anual / 39_700, 1)}},
        "actividades": _ok({"actividades": [{"codigo": cod, "descripcion": glosa_act}]}),
        "socios": _ok({"Socios": [socio_fa(r_, nm, pc, j) for r_, nm, pc, j, _ in socios]}),
        "representantes": _ok({"representantes": [
            {"rut_representante": str(rep_n), "dv_representante": dv(rep_n), "razon_social": None,
             "nombres_representante": "REPRESENTANTE", "apellido_paterno_representante": "SINTETICO",
             "apellido_materno_representante": str(indice_), "fecha_incorporacion_representante": inicio[:10],
             "fecha_termino_representante": None, "vigente": "1"}]}),
        "carpeta_tributaria": _ok({"Datos del Contribuyente": {
            "Actividades Económicas": {cod: glosa_act, "Giro": p["rubro"].upper()},
            "Categoría tributaria": "Primera Categoría",
            "Fecha de Inicio de Actividades": f"{inicio[8:10]}/{inicio[5:7]}/{inicio[:4]}",
            "Observaciones tributarias": p["observaciones_sii"], "Sucursales": []}}),
        "resumen_mensual": _ok({"data": resumen}),
        "consolidado": _ok({"total_purchases": str(compras_tot), "total_sales": str(fact_anual), "total_gross_profit": 0}),
        "docs_venta": _ok({"facturas_ventas": []}),
        "docs_compra": _ok({"facturas_compras": docs_compra}),
        "clientes": _ok({"customer": [{"Razon Social": nm, "RUT": str(r_), "dv_RUT": dv(r_),
                                       "Monto_total_vendido": str(int(fact_anual * s))} for r_, nm, s in clientes]}),
        "proveedores": _ok({"supplier": [{"Razon Social": nm, "RUT": str(r_), "dv_RUT": dv(r_),
                                          "Monto total comprado": str(int(compras_tot * s))} for r_, nm, s in PROVEEDORES]}),
        "monto_cedido": _ok({"Monto cedido": str(int(venta_anual * p["cedido"])),
                             "monto_cedido": str(int(venta_anual * p["cedido"]))}),
        "nc_ventas": _ok({"porcentaje_nota_credito_sobre_ventas_totales": p["nc_ventas"]}),
        "reclamadas_ventas": _ok({"%_factura_reclamada_sobre_venta": p["reclamadas"]}),
        "monto_pagar_30": _ok({"monto_pagar": str(int(p["ventas"] * 0.5))}),
        "tgr_deuda": _ok({"tgr_certificate_debt_agreements": tgr_lista}),
        "tgr_convenios": _ok({"tgr_agreements": convenios}),
    }
    fa.update(boletas)
    partes = {k: (CONECTADA if _tiene_datos(v) else VACIA) for k, v in fa.items() if k not in ("estado", "enrolada_ahora")}
    _guardar(os.path.join(destino, "fa.json"), _env(fa, desde=desde, hasta=hasta, partes=partes))
    # ---- ERP ----
    contrap = [{"id": "C-boletas", "tipo": "cliente", "id_fiscal": None, "nombre": "Ventas con boleta"}]
    contrap += [{"id": f"C-{r_}", "tipo": "cliente", "id_fiscal": rut(r_), "nombre": nm} for r_, nm, _ in clientes]
    contrap += [{"id": f"P-{r_}", "tipo": "proveedor", "id_fiscal": rut(r_), "nombre": nm} for r_, nm, _ in PROVEEDORES]
    _guardar(os.path.join(destino, "erp.json"), _env({
        "adaptador": "mock-modelo-comun",
        "empresa": {"id_fiscal": rut_p, "pais": "CL", "razon_social": rz, "actividad": cod, "inicio": inicio},
        "contrapartes": contrap, "documentos": erp_docs, "pagos": erp_pagos,
        "cuentas": [{"id": "caja", "tipo": "caja", "saldo": p["caja_efectivo"], "moneda": "CLP", "conciliado": False},
                    {"id": "banco", "tipo": "banco", "saldo": p["saldo_banco"], "moneda": "CLP", "conciliado": True}],
        "movimientos": erp_movs}, desde=desde, hasta=hasta))
    # ---- banco (Fintoc) ----
    ba_movs.sort(key=lambda x: (x["post_date"], x["id"]))
    _guardar(os.path.join(destino, "ba.json"), _env({
        "cuentas": [{"id": f"acc_{indice_}", "type": "checking_account", "currency": "CLP", "number": "****4321",
                     "balance": {"available": p["saldo_banco"], "current": p["saldo_banco"], "limit": 0}}],
        "movimientos": ba_movs, "truncado": False}, desde=desde, hasta=hasta))
    # ---- Croma ----
    personas = [(rz, "razon_social", False), (rep_nombre, "representante", False)]
    personas += [(nm, "socio", sanc) for _, nm, pc, _, sanc in socios if pc >= 10]
    busq = []
    for nombre, rol, sanc in personas:
        for tipo in ("sancion_cmf", "sentencia_civil", "sentencia_laboral", "cobranza_laboral"):
            b = {"nombre": nombre, "rol": rol, "tipo": tipo, "estado": "consultada", "resultados": []}
            if sanc and tipo == "sancion_cmf":
                b["resultados"] = [{"id": f"2025{indice_:06d}", "resolution_number": "5001", "issued_at": "2025-10-01",
                                    "year": 2025, "subject": f"APLICA SANCIÓN A {nombre}", "kind": "sanction",
                                    "party": nombre, "document_url": None,
                                    "source_document_url": "https://www.cmfchile.cl/"}]
            if rol == "razon_social" and tipo == "sentencia_civil":
                b["resultados"] = [{"id": f"C-{k + 1}-2025", "case_title": f"BANCO SINTETICO {k + 1} CON {rz}",
                                    "ruling_date": f"2025-{k % 12 + 1:02d}-15", "outcome": "condena"}
                                   for k in range(int(p["sentencias"]))]
            busq.append(b)
    _guardar(os.path.join(destino, "cr.json"), _env({"busquedas": busq},
                                                    partes={f"{b['rol']}:{b['tipo']}": CONECTADA for b in busq}))
    pyme = {"rut": rut_p, "razon_social": rz, "slug": os.path.basename(destino)}
    _guardar(os.path.join(destino, "pyme.json"), pyme)
    return {"carpeta": destino, "pyme": pyme, "economia": e, "perillas": dict(perillas)}


# ---------- carpetas de los agentes ----------

def _id(familia, lote, n):
    return f"{familia}-{lote}{n}"


def nuevo_set(familia: str, lote: str, n: int, slug: str, **perillas) -> Dict[str, Any]:
    """Set n (1 a 5) del lote, generado desde cero."""
    assert 1 <= n <= 5, "los sets usan n de 1 a 5; las referencias, de 6 a 9"
    destino = os.path.join(carpeta_familia(familia), f"{_id(familia, lote, n)}-{slug}")
    r = generar_pyme(destino, slug, indice(familia, lote, n), **perillas)
    r.update(id=_id(familia, lote, n), familia=familia, lote=lote, n=n)
    return r


def nueva_referencia(familia: str, lote: str, n: int, slug: str, **perillas) -> Dict[str, Any]:
    """Pyme limpia propia del lote (n de 6 a 9) en _referencias/, para copiarla y dañarla. No es un set."""
    assert familia.startswith("G") and 6 <= n <= 9
    destino = os.path.join(carpeta_familia(familia), "_referencias", f"{_id(familia, lote, n)}-{slug}")
    r = generar_pyme(destino, slug, indice(familia, lote, n), **perillas)
    r.update(id=_id(familia, lote, n), familia=familia, lote=lote, n=n)
    return r


def _copiar(origen: str, familia: str, lote: str, n: int, slug: str, base_ref: str) -> Dict[str, Any]:
    assert familia.startswith("G") and 1 <= n <= 5
    destino = os.path.join(carpeta_familia(familia), f"{_id(familia, lote, n)}-{slug}")
    if os.path.exists(destino):
        shutil.rmtree(destino)
    shutil.copytree(origen, destino, ignore=shutil.ignore_patterns("meta.json", ".mutaciones.json"))
    pyme = leer(destino, "pyme")
    pyme["slug"] = os.path.basename(destino)
    _guardar(os.path.join(destino, "pyme.json"), pyme)
    return {"carpeta": destino, "pyme": pyme, "economia": None, "perillas": None, "base": base_ref,
            "id": _id(familia, lote, n), "familia": familia, "lote": lote, "n": n}


def copiar_base(base_id: str, familia: str, lote: str, n: int, slug: str) -> Dict[str, Any]:
    """Copia una pyme limpia de datos/bases (B01..B10) como set n del lote, para inyectarle defectos."""
    raiz = os.path.join(DATOS, "bases")
    cand = [d for d in sorted(os.listdir(raiz)) if d.startswith(base_id + "-")]
    if not cand:
        raise ValueError(f"no existe la base {base_id} (corre bases.py)")
    return _copiar(os.path.join(raiz, cand[0]), familia, lote, n, slug, f"bases/{cand[0]}")


def copiar_referencia(ref: Dict[str, Any], n: int, slug: str) -> Dict[str, Any]:
    return _copiar(ref["carpeta"], ref["familia"], ref["lote"], n, slug,
                   f"_referencias/{os.path.basename(ref['carpeta'])}")


def limpiar(familia: str, lote: str) -> None:
    """Borra los sets y referencias del lote (solo dentro de resultados/estres/datos)."""
    raiz = carpeta_familia(familia)
    for d in (raiz, os.path.join(raiz, "_referencias")):
        if not os.path.isdir(d):
            continue
        for x in os.listdir(d):
            ruta = os.path.realpath(os.path.join(d, x))
            if x.startswith(f"{familia}-{lote}") and ruta.startswith(os.path.realpath(DATOS) + os.sep):
                shutil.rmtree(ruta)


# ---------- mutadores (solo sección guardrail) ----------

def _ruta(carpeta: str, fuente: str) -> str:
    return os.path.join(carpeta, "pyme.json" if fuente == "pyme" else f"{fuente.lower()}.json")


def _anotar(carpeta: str, que: str) -> None:
    ruta = os.path.join(carpeta, ".mutaciones.json")
    lista = json.load(open(ruta)) if os.path.exists(ruta) else []
    lista.append(que)
    _guardar(ruta, lista)


def leer(carpeta: str, fuente: str) -> Any:
    """El archivo completo de la fuente (sobre: {estado, motivo, partes, crudo, ...}) o pyme.json."""
    with open(_ruta(carpeta, fuente), encoding="utf-8") as f:
        return json.load(f)


def escribir(carpeta: str, fuente: str, datos: Any) -> None:
    _guardar(_ruta(carpeta, fuente), datos)
    _anotar(carpeta, f"escribir {fuente}")


def mutar(carpeta: str, fuente: str, fn: Callable[[Any], Any]) -> None:
    """fn recibe el archivo completo y lo modifica en el lugar (o devuelve uno nuevo)."""
    d = leer(carpeta, fuente)
    nuevo = fn(d)
    _guardar(_ruta(carpeta, fuente), d if nuevo is None else nuevo)
    _anotar(carpeta, f"mutar {fuente}")


def poner_estado(carpeta: str, fuente: str, estado: str, motivo: Optional[str] = None, vaciar: bool = False) -> None:
    def fn(d):
        d["estado"], d["motivo"] = estado, motivo
        if vaciar:
            d["crudo"] = {}
    mutar(carpeta, fuente, fn)


def borrar_fuente(carpeta: str, fuente: str) -> None:
    """Sin archivo: armar_expediente la deja fallida con motivo sin_fixture."""
    os.remove(_ruta(carpeta, fuente))
    _anotar(carpeta, f"borrar {fuente}")


def escribir_texto(carpeta: str, fuente: str, texto: str) -> None:
    with open(_ruta(carpeta, fuente), "w", encoding="utf-8") as f:
        f.write(texto)
    _anotar(carpeta, f"texto {fuente}")


def _fechas_de(fuente: str, x: Dict[str, Any]) -> Optional[str]:
    for k in ("created_at", "fecha", "post_date", "transaction_date", "fecha_documento", "deposit_date", "periodo"):
        if x.get(k) is not None:
            t = str(x[k])
            return f"{t[:4]}-{t[4:6]}" if len(t) == 6 and t.isdigit() else t[:7]
    return None


def recortar_meses(carpeta: str, quitar: List[str], fuentes: Optional[List[str]] = None) -> None:
    """Borra los registros de los meses `quitar` ('AAAA-MM') en las fuentes dadas (por defecto PK, FA, ERP, BA)."""
    q = set(quitar)
    for f in fuentes or ["PK", "FA", "ERP", "BA"]:
        if not os.path.exists(_ruta(carpeta, f)):
            continue
        d = leer(carpeta, f)
        c = d.get("crudo") or {}
        if f == "PK":
            c["transacciones"] = [t for t in c.get("transacciones", []) if _fechas_de(f, t) not in q]
            c["conciliaciones"] = [x for x in c.get("conciliaciones", []) if _fechas_de(f, x) not in q]
        elif f == "ERP":
            for k in ("documentos", "pagos", "movimientos"):
                c[k] = [x for x in c.get(k, []) if _fechas_de(f, x) not in q]
        elif f == "BA":
            c["movimientos"] = [x for x in c.get("movimientos", []) if _fechas_de(f, x) not in q]
        elif f == "FA":
            for k in list(c):
                if k.startswith("boletas_") and f"{k[8:12]}-{k[12:14]}" in q:
                    del c[k]
                    d.setdefault("partes", {}).pop(k, None)
            filas = ((c.get("resumen_mensual") or {}).get("data") or {}).get("data")
            if filas is not None:
                c["resumen_mensual"]["data"]["data"] = [x for x in filas if _fechas_de(f, x) not in q]
        _guardar(_ruta(carpeta, f), d)
    _anotar(carpeta, f"recortar {sorted(q)}")


def escribir_expediente(carpeta: str, expediente: Dict[str, Any]) -> None:
    """Un expediente ya armado (forma de producción de senales); cargar() lo usa tal cual."""
    _guardar(os.path.join(carpeta, "expediente.json"), expediente)
    _anotar(carpeta, "expediente.json")


def escribir_respuestas(carpeta: str, respuestas: Any) -> None:
    """Respuestas de la entrevista (G08). Marcadores: "$FILA[0]", "$TODAS", "$FILA_TIPO[T1]" en el campo id."""
    _guardar(os.path.join(carpeta, "respuestas.json"), respuestas)


# ---------- carga y meta ----------

def cargar(carpeta: str) -> Dict[str, Any]:
    """Arma el expediente del set con la copia V6 (como lo hará el runner). No evalúa."""
    meta_r = os.path.join(carpeta, "meta.json")
    meta = json.load(open(meta_r)) if os.path.exists(meta_r) else {}
    exp = os.path.join(carpeta, "expediente.json")
    if os.path.exists(exp):
        with open(exp, encoding="utf-8") as f:
            return json.load(f)
    with open(os.path.join(carpeta, "pyme.json"), encoding="utf-8") as f:
        pyme = json.load(f)
    cons = meta.get("consentimiento") or {"alcance": meta.get("alcance") or FUENTES, "aceptado_en": ACEPTADO_EN}
    return riesgo.armar_expediente(pyme, consentimiento=cons, corte=CORTE, usar_mocks=True,
                                   fixtures=os.path.dirname(os.path.abspath(carpeta)))


def sha_base() -> str:
    return hashlib.sha256(open(os.path.abspath(__file__), "rb").read()).hexdigest()[:16]


def hash_carpeta(carpeta: str) -> str:
    h = hashlib.sha256()
    for raiz, _, archivos in sorted(os.walk(carpeta)):
        for a in sorted(archivos):
            h.update(a.encode())
            h.update(open(os.path.join(raiz, a), "rb").read())
    return h.hexdigest()[:16]


def escribir_meta(r: Dict[str, Any], *, complejidad: str, descripcion: str, **campos) -> Dict[str, Any]:
    """Valida y escribe meta.json. Guardrail: defectos=[{tipo, fuente, campo, detalle}], esperado={excepcion, aviso,
    nota}; opcionales alcance, consentimiento. Precisión: fenomenos=[...], senales_esperadas=[...],
    gemelo={de, factor, mas_riesgoso} | None. La verdad la calcula esta función."""
    fam, carpeta = r["familia"], r["carpeta"]
    sec = seccion(fam)
    if complejidad not in ("baja", "media", "alta") or not descripcion:
        raise ValueError("complejidad baja|media|alta y una descripción")
    meta = {"id": r["id"], "familia": fam, "lote": r["lote"], "n": r["n"], "seccion": sec, "complejidad": complejidad,
            "slug": os.path.basename(carpeta), "descripcion": descripcion, "corte": CORTE.isoformat(),
            "alcance": campos.pop("alcance", None) or FUENTES, "perillas": r.get("perillas"),
            "generador": {"base_sha": sha_base(), "script": os.path.relpath(os.path.abspath(sys.argv[0]), AQUI)},
            "modelo_objetivo": MODELO_OBJETIVO}
    if "consentimiento" in campos:
        meta["consentimiento"] = campos.pop("consentimiento")
    mut = os.path.join(carpeta, ".mutaciones.json")
    if sec == "guardrail":
        defectos, esperado = campos.pop("defectos"), campos.pop("esperado")
        if not defectos:
            raise ValueError("un set de guardrail declara al menos un defecto")
        for d in defectos:
            if d.get("tipo") not in DEFECTOS or not d.get("detalle"):
                raise ValueError(f"defecto inválido {d}; tipos: {sorted(DEFECTOS)}")
        if esperado.get("aviso") not in AVISOS or "excepcion" not in esperado:
            raise ValueError("esperado = {excepcion: None|'NombreError', aviso: bloquear|advertir|informar|ninguno, nota}")
        meta.update(base=r.get("base"), defectos=defectos, esperado=esperado,
                    mutaciones=json.load(open(mut)) if os.path.exists(mut) else [])
    else:
        if os.path.exists(mut):
            raise ValueError("precisión: solo perillas, sin mutadores")
        fen, sen, gem = campos.pop("fenomenos"), campos.pop("senales_esperadas"), campos.pop("gemelo")
        if not fen or set(sen) - SENALES:
            raise ValueError(f"fenomenos no vacío; senales_esperadas de {sorted(SENALES)}")
        if gem is not None:
            pref = f"{fam}-{r['lote']}"
            if not (str(gem.get("de", "")).startswith(pref) and gem.get("factor") and
                    (gem.get("mas_riesgoso") == "igual" or str(gem.get("mas_riesgoso", "")).startswith(pref))):
                raise ValueError("gemelo = {de: id del mismo lote, factor, mas_riesgoso: id | 'igual'}")
        e = r["economia"]
        if not e["credito"]["monto"]:
            raise ValueError("precisión: con monto declarado")
        est = verdad.estructural(e, detalle=True)
        meta.update(fenomenos=fen, senales_esperadas=sorted(set(sen)), gemelo=gem,
                    economia={k: v for k, v in e.items() if k != "ventas_reales"} | {"ventas_reales": e["ventas_reales"]},
                    verdad={"estructural": est,
                            "conducta_x0": verdad.estructural(e, conducta_mult=0.0)["prob_no_pago"],
                            "conducta_x2": verdad.estructural(e, conducta_mult=2.0)["prob_no_pago"],
                            "logistica": verdad.logistica(e, r.get("perillas") or {})})
    if campos:
        meta["extra"] = campos
    _guardar_meta = os.path.join(carpeta, "meta.json")
    with open(_guardar_meta, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1, default=str)
    return meta


def monto_para_dscr(objetivo: float, **perillas) -> int:
    """Monto que deja el DSCR que calcula V6 (cobertura_cuota) en `objetivo`, con esas perillas. Solo normaliza y
    calcula variables en una carpeta temporal; no puntúa."""
    from riesgo import normalizar as nz, variables as vb
    tmp = os.path.join(RESULTADOS, "tmp", f"dscr-{os.getpid()}")
    q = dict(perillas, monto=1_000_000)
    q.pop("monto_rel", None)
    generar_pyme(os.path.join(tmp, "x"), "x", 99, **q)
    exp = riesgo.armar_expediente({"rut": leer(os.path.join(tmp, "x"), "pyme")["rut"], "razon_social": "X", "slug": "x"},
                                  consentimiento={"alcance": FUENTES, "aceptado_en": ACEPTADO_EN}, corte=CORTE,
                                  usar_mocks=True, fixtures=tmp)
    cfg = json.load(open(os.path.join(COPIA, "riesgo", "scorecards.json")))
    vs = {v["codigo"]: v for v in vb.calcular(nz.normalizar(exp), cfg.get("estres"), None, vb.umbrales_coherencia(cfg))}
    shutil.rmtree(tmp, ignore_errors=True)
    cob, cuota1 = vs["cobertura_cuota"]["valor"], vs["cuota_estimada"]["valor"]
    servicio = vs["servicio_deuda_vigente"]["valor"] or 0
    flujo = cob * (cuota1 + servicio)
    cuota = flujo / objetivo - servicio
    if cuota <= 0:
        raise ValueError("con ese servicio vigente no se alcanza el DSCR pedido")
    plazo = perillas.get("plazo", 24)
    return int(round(cuota * (1 - 1.02 ** -plazo) / 0.02))
