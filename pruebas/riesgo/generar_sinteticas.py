"""Dataset sintético para probar a ciegas el modelo de riesgo (modules/riesgo).

    python3 pruebas/riesgo/generar_sinteticas.py

Escribe pruebas/riesgo/pymes/<slug>/{dec,kyc,pk,fa,erp,cr}.json con la misma forma que
demo/fixtures/pymes/generar_panaderia.py (Marco), pero con perfiles parametrizados: cada perfil
cambia una o dos perillas respecto de una pyme sana, para saber qué debería mover en el modelo.
No toca demo/fixtures/pymes. Datos ficticios; semilla fija por slug (misma salida cada vez).
"""
from __future__ import annotations

import json
import os
import random
import sys
import zlib
from datetime import date, timedelta

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(RAIZ, "modules"))
from riesgo.obtencion.fapro import _tiene_datos  # noqa: E402
from riesgo.obtencion.fuente import CONECTADA, VACIA, resultado  # noqa: E402

SALIDA = os.path.join(os.path.dirname(__file__), "pymes")
CORTE = date(2026, 12, 6)
TODOS_LOS_MESES = [(2025, 11), (2025, 12)] + [(2026, m) for m in range(1, 12)]  # 13 meses, igual que Marco
ESTACIONAL = {1: 0.92, 2: 0.9, 3: 0.97, 4: 1.0, 5: 1.0, 6: 0.98, 7: 1.02, 8: 0.98, 9: 1.12, 10: 1.0, 11: 1.03, 12: 1.2}

# Pyme sana de referencia. Cada perfil de PERFILES pisa solo lo que cambia.
BASE = {
    "ventas": 9_000_000,          # neto mensual real
    "tendencia": 0.06,            # crecimiento anual
    "n_meses": 13,                # meses de historia hasta nov-2026
    "ratio_pk": 0.70,             # cobrado por Payku / declarado al SII
    "meses_t1": set(),            # meses en que cobra más de lo que declara
    "caida_trimestre": 1.0,       # factor de las ventas de sep-nov 2026
    "compras": 0.52,              # compras / ventas
    "costo": 0.55,                # costo de venta en el ERP
    "gastos": 0.28,               # remuneraciones + arriendo + servicios / ventas
    "ruido": 0.06,                # desviación mensual de las ventas (ruido normal, semilla fija)
    "deuda": 0, "cuota": 0,       # deuda financiera vigente y su cuota mensual
    "monto": 10_000_000, "plazo": 24, "destino": "capital_de_trabajo",
    "kyc_ok": True,
    "socio_sancionado": False,
    "prob_atraso": 0.0,           # facturas de proveedores pagadas con 42 días de atraso
    "erp_omite_compras": False,   # T3: compras del SII que no están en el ERP
    "tgr_deuda": 0,               # T6
    "cedido": 0.0,                # T8: fracción de ventas cedida a factoring
    "clientes": (0.32, 0.26, 0.22, 0.20),  # reparto de las ventas con factura
    "saldo_banco": 7_400_000,
}

PERFILES = {
    # control: debería salir verde, sin dudas de peso
    "sana-estable": {},
    "sana-grande": {"ventas": 25_000_000, "tendencia": 0.12, "monto": 20_000_000, "saldo_banco": 30_000_000},
    # capacidad de pago: T10 y estrés
    "sobreendeudada": {"deuda": 60_000_000, "cuota": 2_800_000, "monto": 40_000_000, "plazo": 24},
    # T1: cobra por Payku más de lo que declara todo el año
    "subdeclara-sii": {"ratio_pk": 1.35, "meses_t1": {(2026, m) for m in range(1, 12)}},
    # G1: KYC no verificado -> compuerta cae, rojo y sin global
    "sin-kyc": {"kyc_ok": False},
    # Croma: socio sancionado por la CMF (va al informe, no es pregunta)
    "socio-sancionado": {"socio_sancionado": True},
    # G3: 6 meses de historia (< 12)
    "historia-6-meses": {"n_meses": 6},  # borde: G3 pide 6, debería pasar
    "historia-4-meses": {"n_meses": 4},  # G3 cae: sin calificación
    # T4 + T7: ventas cayendo fuerte y atrasos con proveedores
    "en-caida": {"tendencia": -0.35, "caida_trimestre": 0.55, "prob_atraso": 0.40},
    # T3 + T6 + T8 + T9: deuda oculta, deuda fiscal, factoring y un cliente dominante
    "banderas-varias": {"erp_omite_compras": True, "tgr_deuda": 3_500_000, "cedido": 0.45,
                        "clientes": (0.70, 0.10, 0.10, 0.10)},
    # T11: formulario sin monto, plazo ni destino
    "sin-formulario": {"monto": None, "plazo": None, "destino": None},
    # margen negativo: compra más de lo que vende
    "margen-negativo": {"compras": 0.85, "costo": 0.95, "gastos": 0.30},
}


def ok(data):
    return {"status": "success", "code": 1, "data": data, "message": "Ejecución correcta"}


def dias_del_mes(a: int, m: int) -> int:
    return (date(a + (m == 12), m % 12 + 1, 1) - date(a, m, 1)).days


def generar(slug: str, ajustes: dict, indice: int) -> None:
    p = dict(BASE, **ajustes)
    rnd = random.Random(zlib.crc32(slug.encode()))
    rut, dv = str(77200000 + indice * 1111), str(indice % 10)
    rz = slug.upper().replace("-", " ") + " SPA"
    meses = TODOS_LOS_MESES[-p["n_meses"]:]
    desde = date(*meses[0], 1)
    hasta = date(2026, 11, 30)
    carpeta = os.path.join(SALIDA, slug)
    os.makedirs(carpeta, exist_ok=True)

    def guardar(nombre, datos):
        with open(os.path.join(carpeta, f"{nombre}.json"), "w", encoding="utf-8") as f:
            json.dump(datos, f, ensure_ascii=False, indent=1)

    ruido = {am: 1 + rnd.gauss(0, p["ruido"]) for am in TODOS_LOS_MESES}

    def real_neto(a, m):
        i = TODOS_LOS_MESES.index((a, m))
        v = p["ventas"] * (1 + p["tendencia"] * i / 12) * ESTACIONAL[m] * ruido[(a, m)]
        if (a, m) in {(2026, 9), (2026, 10), (2026, 11)}:
            v *= p["caida_trimestre"]
        return int(v)

    def declarado_neto(a, m):
        return int(real_neto(a, m) * (0.72 if (a, m) in p["meses_t1"] else 1.0))

    # DEC y KYC
    dec = {"rubro": "comercio", "deuda_financiera": p["deuda"], "cuotas_vigentes_mes": p["cuota"]}
    for k_dec, k in (("monto_solicitado", "monto"), ("plazo_meses", "plazo"), ("destino_fondos", "destino")):
        if p[k] is not None:
            dec[k_dec] = p[k]
    guardar("dec", resultado(CONECTADA, dec))
    rep_rut, rep_nombre = f"{15000000 + indice * 7}-{indice % 9}", "REPRESENTANTE SINTETICO " + str(indice)
    guardar("kyc", resultado(CONECTADA, {"kyc_ok": p["kyc_ok"], "verificado_en": "2026-12-05" if p["kyc_ok"] else None,
                                         "representante": {"rut": rep_rut, "nombre": rep_nombre}}))

    # Payku
    transacciones, conciliaciones, tid = [], [], 600000 + indice * 100000
    for a, m in meses:
        ratio = 1.30 if (a, m) in p["meses_t1"] else p["ratio_pk"]
        bruto_obj = declarado_neto(a, m) * ratio * 1.19
        ticket = max(5, int(p["ventas"] / 9_000_000 * 60))
        acumulado, lote = 0, []
        while acumulado < bruto_obj:
            tid += 1
            monto = rnd.randint(ticket // 2, ticket * 2) * 1000
            dia = rnd.randint(1, dias_del_mes(a, m))
            r = rnd.random()
            estado = "rejected" if r < 0.03 else "success"
            anulada = r > 0.99
            t = {"id": str(tid), "status": estado,
                 "created_at": f"{a}-{m:02d}-{dia:02d} {rnd.randint(8, 20):02d}:{rnd.randint(0, 59):02d}:00",
                 "amount": monto, "order": str(tid), "subject": "Pedido",
                 "payment": {"media": rnd.choice(["Webpay", "Webpay", "Mach", "Transferencia"]),
                             "deposit_date": (date(a, m, dia) + timedelta(days=2)).isoformat(), "currency": "CLP"},
                 "nullify": {"status": "complete"} if anulada else None, "gateway_response": {"status": estado}}
            transacciones.append(t)
            if estado == "success" and not anulada:
                acumulado += monto
                lote.append(t)
        for semana in range(4):
            bruto = sum(t["amount"] for t in lote[semana::4])
            fee = round(bruto * 0.029)
            conciliaciones.append({"id": f"C{a}{m:02d}{semana}", "created_at": f"{a}-{m:02d}-{7 * semana + 7:02d} 10:00:00",
                                   "amount_available": 0, "amount_deposit": bruto - fee, "status": "paid_out",
                                   "destiny": "bank", "currency": "CLP", "wallet": None,
                                   "transaction": [{"transaction_id": f"agrupado-{a}{m:02d}{semana}", "order": "varios",
                                                    "amount": str(bruto), "fee": str(fee), "amount_deposit": bruto - fee,
                                                    "deposit_date": f"{a}-{m:02d}-{7 * semana + 7:02d}", "media": "Webpay"}]})
    guardar("pk", resultado(CONECTADA, {"transacciones": transacciones, "conciliaciones": conciliaciones},
                            desde=desde.isoformat(), hasta=hasta.isoformat()))

    # Fapro (SII) y ERP
    proveedores = [("76111222", "1", "PROVEEDOR UNO SPA", 0.45), ("76333444", "K", "PROVEEDOR DOS LTDA", 0.25),
                   ("76555666", "2", "PROVEEDOR TRES SPA", 0.18), ("76777888", "3", "PROVEEDOR CUATRO LTDA", 0.12)]
    clientes = [(f"7690{k}100", str(k + 4), f"CLIENTE {k + 1} SPA", s) for k, s in enumerate(p["clientes"])]
    resumen, docs_compra, folio = [], [], 9000
    erp_docs, erp_pagos, erp_movs = [], [], []
    did = pid = 0
    for a, m in meses:
        dn, rn = declarado_neto(a, m), real_neto(a, m)
        facturas_venta = int(dn * 0.25)
        compras_neto = int(rn * p["compras"])
        resumen.append({"rut": f"{rut}-{dv}", "company_id": "77", "operacion": "VENTA", "periodo": f"{a}{m:02d}",
                        "monto_neto": str(facturas_venta), "monto_exento": "0", "total_neto": str(facturas_venta)})
        resumen.append({"rut": f"{rut}-{dv}", "company_id": "77", "operacion": "COMPRA", "periodo": f"{a}{m:02d}",
                        "monto_neto": str(compras_neto), "monto_exento": "0", "total_neto": str(compras_neto)})
        for rut_p, dv_p, nombre_p, share in proveedores:
            for k in range(2):
                folio += 1
                neto = int(compras_neto * share / 2)
                dia = 5 + 12 * k
                docs_compra.append({"folio": str(folio), "fecha_documento": f"{a}-{m:02d}-{dia:02d}",
                                    "fecha_recepcion_sii": f"{a}-{m:02d}-{dia:02d}", "tipo_documento": "33",
                                    "rut_emisor": rut_p, "dv_emisor": dv_p, "rut_deudor": rut, "dv_deudor": dv,
                                    "razon_social_emisor": nombre_p, "monto_total_factura": str(round(neto * 1.19)),
                                    "fecha_de_reclamo": None, "evento_receptor": "Recibo otorgado por el receptor",
                                    "estado_cesion": "0", "rut_cesionario": None, "notas_debito_asociadas": []})
                if p["erp_omite_compras"] and share >= 0.25 and k == 1:
                    continue  # compra en el SII que el ERP no tiene
                did += 1
                fecha = date(a, m, dia)
                venc = fecha + timedelta(days=30)
                erp_docs.append({"id": f"D{did}", "tipo": "compra", "contraparte": f"P-{rut_p}", "fecha": fecha.isoformat(),
                                 "neto": neto, "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                                 "estado": "pagado", "vencimiento": venc.isoformat(), "numero_fiscal": str(folio)})
                atraso = 42 if rnd.random() < p["prob_atraso"] else rnd.randint(-5, 5)
                pago = venc + timedelta(days=atraso)
                if pago < CORTE:
                    pid += 1
                    erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"P-{rut_p}",
                                      "fecha": pago.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                      "cuenta": "banco"})
        for semana in range(4):
            did += 1
            neto = rn * 0.75 / 4
            erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": "C-boletas",
                             "fecha": f"{a}-{m:02d}-{7 * semana + 7:02d}", "neto": round(neto),
                             "impuesto": round(neto * 0.19), "total": round(neto * 1.19), "estado": "pagado",
                             "vencimiento": None, "numero_fiscal": None, "costo": round(neto * p["costo"])})
        for rut_c, dv_c, nombre_c, share in clientes:
            did += 1
            neto = rn * 0.25 * share
            fecha = date(a, m, 10)
            erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": f"C-{rut_c}", "fecha": fecha.isoformat(),
                             "neto": round(neto), "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                             "estado": "pagado", "vencimiento": (fecha + timedelta(days=30)).isoformat(),
                             "numero_fiscal": None, "costo": round(neto * p["costo"])})
            cobro = fecha + timedelta(days=rnd.randint(28, 40))
            if cobro < CORTE:
                pid += 1
                erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"C-{rut_c}",
                                  "fecha": cobro.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                  "cuenta": "banco"})
        g = rn * p["gastos"]
        egresos = [("compras", round(compras_neto * 1.19)), ("remuneraciones", round(g * 0.6)),
                   ("arriendo", round(g * 0.28)), ("servicios basicos", round(g * 0.12)),
                   ("iva y ppm", round(dn * 0.19 * 0.45))]
        if p["cuota"]:
            egresos.append(("cuota credito vigente", p["cuota"]))
        erp_movs.append({"cuenta": "banco", "fecha": f"{a}-{m:02d}-28", "monto": round(rn * 1.19),
                         "concepto": "ventas del mes", "referencia": None})
        for concepto, monto in egresos:
            erp_movs.append({"cuenta": "banco", "fecha": f"{a}-{m:02d}-28", "monto": -monto, "concepto": concepto,
                             "referencia": None})

    boletas = {}
    for a, m in meses:
        neto_b = int(declarado_neto(a, m) * 0.75)
        boletas[f"boletas_{a}{m:02d}"] = ok([{"operacion": "VENTA", "estado": "REGISTRO", "dcv_codigo": 3400000000 + m,
                                              "periodo": a * 100 + m, "tipo_documento": 39,
                                              "nombre_tipo_documento": "Total Oper. del mes Boleta Electr.",
                                              "total_documentos": neto_b // 7000, "monto_exento": 0,
                                              "monto_neto": neto_b, "iva_recuperable": round(neto_b * 0.19),
                                              "iva_uso_comun": 0, "iva_no_recuperable": 0,
                                              "monto_total": round(neto_b * 1.19)}])
    total_ventas_fact = sum(int(declarado_neto(a, m) * 0.25) for a, m in meses[-12:])
    total_compras = sum(int(r["total_neto"]) for r in resumen if r["operacion"] == "COMPRA")
    venta_anual = sum(declarado_neto(a, m) for a, m in meses[-12:])
    socios = [("15000001", "1", None, "SOCIA", "UNO", 60.0), ("15000002", "2", None, "SOCIO", "DOS", 40.0)]
    if p["socio_sancionado"]:
        socios = [("15000001", "1", None, "SOCIA", "UNO", 55.0), ("15000002", "2", None, "SOCIO", "DOS", 30.0),
                  ("76543299", "9", "INVERSIONES SANCIONADAS SPA", None, None, 15.0)]
    fa = {
        "estado": {"status": "success", "data": {"conectada": True}},
        "enrolada_ahora": False,
        "perfil": ok({"company": {"authentication": "password", "business_name": rz, "connected": 1, "es_mipyme": "1",
                                  "rut": f"{rut}-{dv}", "start_activities_date": "2018-05-01 00:00:00",
                                  "has_taxfolder": True}}),
        "certificado": {"status": "success", "code": "1", "data": {"estado": "VIGENTE",
                                                                  "certificado_vigencia": "<pdf omitido>",
                                                                  "estatutos_actualizados": "<pdf omitido>"}},
        "categoria": {"status": "success", "data": {"categoria": "Pequeña Empresa", "tramo": 5,
                                                    "tramo_label": "1er Rango Pequeña Empresa", "tiene_datos": True,
                                                    "venta_clp": venta_anual, "venta_uf": round(venta_anual / 39_700, 1)}},
        "actividades": ok({"actividades": [{"codigo": "471100", "descripcion": "VENTA AL POR MENOR EN COMERCIOS"}]}),
        "socios": ok({"Socios": [
            {"rut_socio": r, "dv_socio": d, "razon_social": rs, "nombres_socio": n, "apellido_paterno_socio": ap,
             "apellido_materno_socio": "SINTETICO" if n else None, "porcentaje_capital": f"{pc:.3f}",
             "porcentaje_utilidad": f"{pc:.3f}", "vigente": "1", "fecha_incorporacion_socio": "2018-05-01",
             "fecha_termino_socio": None} for r, d, rs, n, ap, pc in socios]}),
        "representantes": ok({"representantes": [
            {"rut_representante": rep_rut.split("-")[0], "dv_representante": rep_rut.split("-")[1], "razon_social": None,
             "nombres_representante": "REPRESENTANTE", "apellido_paterno_representante": "SINTETICO",
             "apellido_materno_representante": str(indice), "fecha_incorporacion_representante": "2018-05-01",
             "fecha_termino_representante": None, "vigente": "1"}]}),
        "carpeta_tributaria": ok({"Datos del Contribuyente": {
            "Actividades Económicas": {"471100": "VENTA AL POR MENOR EN COMERCIOS", "Giro": "COMERCIO"},
            "Categoría tributaria": "Primera Categoría", "Fecha de Inicio de Actividades": "01/05/2018",
            "Observaciones tributarias": "No tiene observaciones.", "Sucursales": []}}),
        "resumen_mensual": ok({"data": resumen}),
        "consolidado": ok({"total_purchases": str(total_compras), "total_sales": str(total_ventas_fact),
                           "total_gross_profit": 0}),
        "docs_venta": ok({"facturas_ventas": []}),
        "docs_compra": ok({"facturas_compras": docs_compra}),
        "clientes": ok({"customer": [{"Razon Social": n, "RUT": r, "dv_RUT": d,
                                      "Monto_total_vendido": str(int(total_ventas_fact * s))} for r, d, n, s in clientes]}),
        "proveedores": ok({"supplier": [{"Razon Social": n, "RUT": r, "dv_RUT": d,
                                         "Monto total comprado": str(int(total_compras * s))}
                                        for r, d, n, s in proveedores]}),
        "monto_cedido": ok({"Monto cedido": str(int(venta_anual * p["cedido"])),
                            "monto_cedido": str(int(venta_anual * p["cedido"]))}),
        "nc_ventas": ok({"porcentaje_nota_credito_sobre_ventas_totales": 0.012}),
        "reclamadas_ventas": ok({"%_factura_reclamada_sobre_venta": 0.0}),
        "monto_pagar_30": ok({"monto_pagar": str(int(p["ventas"] * 0.5))}),
        "tgr_deuda": ok({"tgr_certificate_debt_agreements": (
            [{"folio": "TGR-1", "total": str(p["tgr_deuda"]), "has_tgr_agreement": False}] if p["tgr_deuda"] else [])}),
        "tgr_convenios": ok({"tgr_agreements": []}),
    }
    fa.update(boletas)
    partes = {k: (CONECTADA if _tiene_datos(v) else VACIA) for k, v in fa.items() if k not in ("estado", "enrolada_ahora")}
    guardar("fa", resultado(CONECTADA, fa, desde=desde.isoformat(), hasta=hasta.isoformat(), partes=partes))

    contrapartes = [{"id": "C-boletas", "tipo": "cliente", "id_fiscal": None, "nombre": "Ventas con boleta"}]
    contrapartes += [{"id": f"C-{r}", "tipo": "cliente", "id_fiscal": f"{r}-{d}", "nombre": n} for r, d, n, _ in clientes]
    contrapartes += [{"id": f"P-{r}", "tipo": "proveedor", "id_fiscal": f"{r}-{d}", "nombre": n}
                     for r, d, n, _ in proveedores]
    guardar("erp", resultado(CONECTADA, {
        "adaptador": "mock-modelo-comun",
        "empresa": {"id_fiscal": f"{rut}-{dv}", "pais": "CL", "razon_social": rz, "actividad": "471100",
                    "inicio": "2018-05-01"},
        "contrapartes": contrapartes, "documentos": erp_docs, "pagos": erp_pagos,
        "cuentas": [{"id": "caja", "tipo": "caja", "saldo": 500_000, "moneda": "CLP", "conciliado": False},
                    {"id": "banco", "tipo": "banco", "saldo": p["saldo_banco"], "moneda": "CLP", "conciliado": True}],
        "movimientos": erp_movs,
    }, desde=desde.isoformat(), hasta=hasta.isoformat()))

    # Croma
    personas = [(rz, "razon_social"), (rep_nombre, "representante")]
    personas += [(rs or f"{n} {ap} SINTETICO", "socio") for _, _, rs, n, ap, _ in socios]
    busquedas = []
    for nombre, rol in personas:
        for tipo in ("sancion_cmf", "sentencia_civil", "sentencia_laboral", "cobranza_laboral"):
            b = {"nombre": nombre, "rol": rol, "tipo": tipo, "estado": "consultada", "resultados": []}
            if nombre == "INVERSIONES SANCIONADAS SPA" and tipo == "sancion_cmf":
                b["resultados"] = [{"id": "2025100100001", "resolution_number": "5001", "issued_at": "2025-10-01",
                                    "year": 2025, "subject": "APLICA SANCIÓN A INVERSIONES SANCIONADAS SPA",
                                    "kind": "sanction", "party": "INVERSIONES SANCIONADAS SPA", "document_url": None,
                                    "source_document_url": "https://www.cmfchile.cl/"}]
            busquedas.append(b)
    guardar("cr", resultado(CONECTADA, {"busquedas": busquedas},
                            partes={f"{b['rol']}:{b['tipo']}": CONECTADA for b in busquedas}))
    with open(os.path.join(carpeta, "pyme.json"), "w", encoding="utf-8") as f:
        json.dump({"rut": f"{rut}-{dv}", "razon_social": rz, "slug": slug}, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    for i, (slug, ajustes) in enumerate(PERFILES.items(), start=1):
        generar(slug, ajustes, i)
    print(f"{len(PERFILES)} pymes sintéticas en {SALIDA}")
