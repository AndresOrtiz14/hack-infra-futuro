"""Dataset sintético de pymes chilenas (ficticias) para probar modules/riesgo sin tocar su carpeta.

    python3 pruebas/riesgo-sintetico/generar.py

Escribe pruebas/riesgo-sintetico/pymes/<slug>/{dec,kyc,pk,fa,erp,cr}.json con la misma forma que
demo/fixtures/pymes/generar_panaderia.py (la forma real de cada API) y casos.json con lo que un analista
humano esperaría de cada caso (semáforo y disparadores). Todo es inventado: RUT, nombres y montos.

Cada pyme sale de `base()` con unas pocas perillas cambiadas, así cada caso prueba una sola cosa.
"""
from __future__ import annotations

import copy
import json
import os
import random
import sys
from datetime import date, timedelta

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
sys.path.insert(0, os.path.join(RAIZ, "modules"))
from riesgo.obtencion.fapro import _tiene_datos  # noqa: E402
from riesgo.obtencion.fuente import CONECTADA, FALLIDA, VACIA, resultado  # noqa: E402

SALIDA = os.path.join(AQUI, "pymes")
CORTE = date(2026, 12, 6)
TODOS_MESES = [(2025, 11), (2025, 12)] + [(2026, m) for m in range(1, 12)]  # 13 meses, igual que la panadería
ESTACIONAL = {1: 0.92, 2: 0.9, 3: 0.97, 4: 1.0, 5: 1.0, 6: 0.98, 7: 1.02, 8: 0.98, 9: 1.12, 10: 1.0, 11: 1.03, 12: 1.2}


def base(**cambios):
    """Una pyme sana de referencia: vende 12 M netos al mes, crédito chico, todo cuadra."""
    c = {
        "slug": None, "rut": None, "dv": None, "rz": None, "rubro": "comercio", "actividad": ("477399", "VENTA AL POR MENOR"),
        "inicio": "2018-05-01", "ventas_mes": 12_000_000, "crecimiento": 0.06, "ruido": 0.04,
        "meses_activos": 13,            # cuántos de los 13 meses tienen datos (empresa nueva = pocos)
        "meses_cero": [],               # meses (índice 0..12) sin ventas
        "multiplicador_mes": {},        # índice -> factor sobre las ventas reales (picos, caídas)
        "caida_ultimo_trimestre": 1.0,  # factor sobre los 3 últimos meses
        "payku_vs_sii": 0.65,           # cobrado por Payku (neto) / declarado al SII, normal < 1
        "payku_vs_sii_meses": {},       # índice -> cociente para ese mes
        "declara_vs_real": 1.0,         # lo declarado al SII / lo real (subdeclarar < 1)
        "erp_vs_real": 1.0,             # ventas en el ERP / reales
        "costo_ventas": 0.55,           # compras / ventas
        "compras_sin_erp": 0.0,         # fracción de compras del SII que no están en el ERP
        "fijos": 3_200_000,             # remuneraciones + arriendo + servicios al mes
        "caja": 900_000, "banco": 9_000_000,
        "monto": 10_000_000, "plazo": 36, "destino": "capital_de_trabajo",
        "deuda": 0, "cuota_vigente": 0, "garantia": None,
        "socios": [("15111222", "3", "ANA", "SOTO", "VERA", None, 70.0), ("16222333", "4", "LUIS", "SOTO", "VERA", None, 30.0)],
        "rep": 0,                       # índice del socio que es representante
        "kyc_ok": True, "rep_vigente": True, "socios_estado": "ok",  # ok | vacio
        "sanciones": {},                # nombre -> "exacta" | "parecida"
        "sentencias": {},               # nombre -> tipo (sentencia_civil, sentencia_laboral, cobranza_laboral)
        "clientes_top": [0.18, 0.12, 0.10, 0.08],  # fracción de las facturas de venta
        "cedido": 0.0, "nc": 0.01, "reclamadas": 0.0,
        "atraso_prov": 0.05,            # fracción de facturas de compra pagadas con 42 días de atraso
        "tgr_deuda": 0, "tgr_convenio_atrasado": False,
        "fuentes_estado": {},           # fuente -> VACIA | FALLIDA
        "observaciones_sii": "No tiene observaciones.",
        "semilla": 1,
    }
    c.update(cambios)
    return c


def dias_del_mes(a, m):
    return ((date(a + (m == 12), m % 12 + 1, 1)) - date(a, m, 1)).days


def ok(data):
    return {"status": "success", "code": 1, "data": data, "message": "Ejecución correcta"}


def generar(c):
    rnd = random.Random(c["semilla"])
    slug, RUT, DV, RZ = c["slug"], c["rut"], c["dv"], c["rz"]
    meses = TODOS_MESES[13 - c["meses_activos"]:]
    desde = date(*meses[0], 1)

    def real(i_abs, a, m):
        if i_abs in c["meses_cero"]:
            return 0
        v = c["ventas_mes"] * (1 + c["crecimiento"] * i_abs / 12) * ESTACIONAL[m] * (1 + rnd.uniform(-c["ruido"], c["ruido"]))
        v *= c["multiplicador_mes"].get(i_abs, 1.0)
        if i_abs >= 10:
            v *= c["caida_ultimo_trimestre"]
        return int(v)

    filas = []
    for a, m in meses:
        i_abs = TODOS_MESES.index((a, m))
        r = real(i_abs, a, m)
        filas.append({"a": a, "m": m, "i": i_abs, "real": r, "dec": int(r * c["declara_vs_real"])})

    carpeta = os.path.join(SALIDA, slug)
    os.makedirs(carpeta, exist_ok=True)

    def guardar(nombre, datos):
        est = c["fuentes_estado"].get(nombre.upper())
        if est == VACIA:
            datos = resultado(VACIA, None, motivo="sin_datos")
        elif est == FALLIDA:
            datos = resultado(FALLIDA, None, motivo="timeout")
        with open(os.path.join(carpeta, f"{nombre}.json"), "w") as f:
            json.dump(datos, f, ensure_ascii=False, indent=1)

    # DEC y KYC
    dec = {"rubro": c["rubro"], "deuda_financiera": c["deuda"], "cuotas_vigentes_mes": c["cuota_vigente"]}
    for k, v in (("monto_solicitado", c["monto"]), ("plazo_meses", c["plazo"]), ("destino_fondos", c["destino"])):
        if v is not None:
            dec[k] = v
    if c["garantia"]:
        dec["garantia_valor"], dec["garantia_tipo"] = c["garantia"]
    guardar("dec", resultado(CONECTADA, dec))
    s_rep = c["socios"][c["rep"]]
    rep_rut = f"{s_rep[0]}-{s_rep[1]}"
    rep_nombre = " ".join(x for x in s_rep[2:5] if x) if s_rep[2] else s_rep[5]
    guardar("kyc", resultado(CONECTADA, {"kyc_ok": c["kyc_ok"], "verificado_en": "2026-12-05",
                                         "representante": {"rut": rep_rut, "nombre": rep_nombre}}))

    # Payku
    transacciones, conciliaciones, tid = [], [], 100000 * (c["semilla"] % 90 + 1)
    for f in filas:
        a, m = f["a"], f["m"]
        coc = c["payku_vs_sii_meses"].get(f["i"], c["payku_vs_sii"])
        bruto_obj = f["dec"] * coc * 1.19
        acumulado, lote = 0, []
        ticket = max(5, int(c["ventas_mes"] / 200_000))
        while acumulado < bruto_obj:
            tid += 1
            monto = rnd.randint(ticket, ticket * 4) * 1000
            dia = rnd.randint(1, dias_del_mes(a, m))
            x = rnd.random()
            estado = "rejected" if x < 0.03 else "success"
            anulada = x > 0.99
            t = {"id": str(tid), "status": estado,
                 "created_at": f"{a}-{m:02d}-{dia:02d} {rnd.randint(8, 20):02d}:{rnd.randint(0, 59):02d}:00",
                 "amount": monto, "order": str(tid), "subject": "Venta",
                 "payment": {"media": rnd.choice(["Webpay", "Webpay", "Mach", "Transferencia"]),
                             "deposit_date": (date(a, m, dia) + timedelta(days=2)).isoformat(), "currency": "CLP"},
                 "nullify": {"status": "complete"} if anulada else None, "gateway_response": {"status": estado}}
            transacciones.append(t)
            if estado == "success" and not anulada:
                acumulado += monto
                lote.append(t)
        for semana in range(4):
            items = lote[semana::4]
            bruto = sum(t["amount"] for t in items)
            fee = round(bruto * 0.029)
            conciliaciones.append({"id": f"C{a}{m:02d}{semana}", "created_at": f"{a}-{m:02d}-{7 * semana + 7:02d} 10:00:00",
                                   "amount_available": 0, "amount_deposit": bruto - fee, "status": "paid_out",
                                   "destiny": "bank", "currency": "CLP", "wallet": None,
                                   "transaction": [{"transaction_id": f"agrupado-{a}{m:02d}{semana}", "order": "varios",
                                                    "amount": str(bruto), "fee": str(fee), "amount_deposit": bruto - fee,
                                                    "deposit_date": f"{a}-{m:02d}-{7 * semana + 7:02d}", "media": "Webpay"}]})
    guardar("pk", resultado(CONECTADA, {"transacciones": transacciones, "conciliaciones": conciliaciones},
                            desde=desde.isoformat(), hasta="2026-11-30"))

    # Fapro (SII) + ERP
    n_cli = len(c["clientes_top"])
    resto = max(0.0, 1 - sum(c["clientes_top"]))
    clientes = [(f"769{k:05d}", str(k % 9), f"CLIENTE {chr(65 + k)} SPA", s) for k, s in enumerate(c["clientes_top"])]
    for k in range(10):  # el resto repartido en 10 clientes chicos
        if resto > 0.001:
            clientes.append((f"7698{k:04d}", str(k), f"CLIENTE MENOR {k + 1} LTDA", resto / 10))
    proveedores = [("76111" + slug[:3].encode().hex()[:3], "1", "PROVEEDOR PRINCIPAL SPA", 0.40),
                   ("76333444", "K", "INSUMOS DEL CENTRO LTDA", 0.30),
                   ("76555666", "2", "DISTRIBUIDORA NORTE SPA", 0.18), ("76777888", "3", "ENVASES SUR LTDA", 0.12)]
    resumen, docs_compra, folio = [], [], 20000
    erp_docs, erp_pagos, erp_movs = [], [], []
    did = pid = 0
    for f in filas:
        a, m, dn, rn = f["a"], f["m"], f["dec"], f["real"]
        fact_venta = int(dn * 0.25)
        compras_neto = int(rn * c["costo_ventas"])
        resumen.append({"rut": f"{RUT}-{DV}", "company_id": "77", "operacion": "VENTA", "periodo": f"{a}{m:02d}",
                        "monto_neto": str(fact_venta), "monto_exento": "0", "total_neto": str(fact_venta)})
        resumen.append({"rut": f"{RUT}-{DV}", "company_id": "77", "operacion": "COMPRA", "periodo": f"{a}{m:02d}",
                        "monto_neto": str(compras_neto), "monto_exento": "0", "total_neto": str(compras_neto)})
        for rut_p, dv_p, nombre_p, share in proveedores:
            for k in range(2):
                folio += 1
                neto = int(compras_neto * share / 2)
                if neto <= 0:
                    continue
                dia = 5 + 12 * k
                docs_compra.append({"folio": str(folio), "fecha_documento": f"{a}-{m:02d}-{dia:02d}",
                                    "fecha_recepcion_sii": f"{a}-{m:02d}-{dia:02d}", "tipo_documento": "33",
                                    "rut_emisor": rut_p, "dv_emisor": dv_p, "rut_deudor": RUT, "dv_deudor": DV,
                                    "razon_social_emisor": nombre_p, "monto_total_factura": str(round(neto * 1.19)),
                                    "fecha_de_reclamo": None, "evento_receptor": "Recibo otorgado por el receptor",
                                    "estado_cesion": "0", "rut_cesionario": None, "notas_debito_asociadas": []})
                if rnd.random() < c["compras_sin_erp"]:
                    continue
                did += 1
                fecha = date(a, m, dia)
                venc = fecha + timedelta(days=30)
                erp_docs.append({"id": f"D{did}", "tipo": "compra", "contraparte": f"P-{rut_p}", "fecha": fecha.isoformat(),
                                 "neto": neto, "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                                 "estado": "pagado", "vencimiento": venc.isoformat(), "numero_fiscal": str(folio)})
                atraso = 42 if rnd.random() < c["atraso_prov"] else rnd.randint(-5, 5)
                pago = venc + timedelta(days=atraso)
                if pago < CORTE:
                    pid += 1
                    erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"P-{rut_p}",
                                      "fecha": pago.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                      "cuenta": "banco"})
        en_erp = rn * c["erp_vs_real"]
        margen = 1 - c["costo_ventas"]
        if en_erp > 0:
            for semana in range(4):
                did += 1
                neto = en_erp * 0.75 / 4
                erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": "C-boletas",
                                 "fecha": f"{a}-{m:02d}-{7 * semana + 7:02d}", "neto": round(neto),
                                 "impuesto": round(neto * 0.19), "total": round(neto * 1.19), "estado": "pagado",
                                 "vencimiento": None, "numero_fiscal": None, "costo": round(neto * (1 - margen))})
            for rut_c, dv_c, nombre_c, share in clientes:
                did += 1
                neto = en_erp * 0.25 * share
                fecha = date(a, m, 10)
                erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": f"C-{rut_c}", "fecha": fecha.isoformat(),
                                 "neto": round(neto), "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                                 "estado": "pagado", "vencimiento": (fecha + timedelta(days=30)).isoformat(),
                                 "numero_fiscal": None, "costo": round(neto * (1 - margen))})
                cobro = fecha + timedelta(days=rnd.randint(28, 40))
                if cobro < CORTE:
                    pid += 1
                    erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"C-{rut_c}",
                                      "fecha": cobro.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                      "cuenta": "banco"})
        fijos = c["fijos"]
        egresos = [("compras", round(compras_neto * 1.19)), ("remuneraciones", int(fijos * 0.62)),
                   ("arriendo", int(fijos * 0.28)), ("servicios basicos", int(fijos * 0.10)),
                   ("iva y ppm", round(dn * 0.19 * 0.45))]
        if c["cuota_vigente"]:
            egresos.append(("cuota credito banco", c["cuota_vigente"]))
        erp_movs.append({"cuenta": "banco", "fecha": f"{a}-{m:02d}-28", "monto": round(rn * 1.19), "concepto": "ventas del mes",
                         "referencia": None})
        for concepto, monto in egresos:
            erp_movs.append({"cuenta": "banco", "fecha": f"{a}-{m:02d}-28", "monto": -monto, "concepto": concepto,
                             "referencia": None})

    boletas = {}
    for f in filas[1:] if len(filas) > 1 else filas:
        a, m = f["a"], f["m"]
        neto_b = int(f["dec"] * 0.75)
        boletas[f"boletas_{a}{m:02d}"] = ok([{"operacion": "VENTA", "estado": "REGISTRO", "dcv_codigo": 3400000000 + m,
                                              "periodo": a * 100 + m, "tipo_documento": 39,
                                              "nombre_tipo_documento": "Total Oper. del mes Boleta Electr.",
                                              "total_documentos": neto_b // 7000, "monto_exento": 0, "monto_neto": neto_b,
                                              "iva_recuperable": round(neto_b * 0.19), "iva_uso_comun": 0,
                                              "iva_no_recuperable": 0, "monto_total": round(neto_b * 1.19)}])
    total_fact = sum(int(f["dec"] * 0.25) for f in filas)
    total_compras = sum(int(r["total_neto"]) for r in resumen if r["operacion"] == "COMPRA")
    venta_anual = sum(f["dec"] for f in filas[-12:])
    tramo = 4 if venta_anual < 2400 * 39_700 else (5 if venta_anual < 10_000 * 39_700 else 6)

    def persona(s, pref):
        rut, dv, nom, ap, am, razon, pct = s
        d = {f"rut_{pref}": rut, f"dv_{pref}": dv, "razon_social": razon, f"nombres_{pref}": nom,
             f"apellido_paterno_{pref}": ap, f"apellido_materno_{pref}": am}
        return d, pct

    socios_api = []
    for s in c["socios"]:
        d, pct = persona(s, "socio")
        d.update({"porcentaje_capital": f"{pct:.3f}", "porcentaje_utilidad": f"{pct:.3f}", "vigente": "1",
                  "fecha_incorporacion_socio": c["inicio"], "fecha_termino_socio": None})
        socios_api.append(d)
    rep_d, _ = persona(s_rep, "representante")
    rep_d.update({"fecha_incorporacion_representante": c["inicio"], "vigente": "1" if c["rep_vigente"] else "0",
                  "fecha_termino_representante": None if c["rep_vigente"] else "2026-06-30"})
    fa = {
        "estado": {"status": "success", "data": {"conectada": True}},
        "enrolada_ahora": False,
        "perfil": ok({"company": {"authentication": "password", "business_name": RZ, "connected": 1, "es_mipyme": "1",
                                  "rut": f"{RUT}-{DV}", "start_activities_date": f"{c['inicio']} 00:00:00",
                                  "has_taxfolder": True}}),
        "certificado": {"status": "success", "code": "1", "data": {"estado": "VIGENTE", "certificado_vigencia": "<pdf omitido>",
                                                                  "estatutos_actualizados": "<pdf omitido>"}},
        "categoria": {"status": "success", "data": {"categoria": "Pequeña Empresa", "tramo": tramo, "tramo_label": f"tramo {tramo}",
                                                    "tiene_datos": True, "venta_clp": venta_anual,
                                                    "venta_uf": round(venta_anual / 39_700, 1)}},
        "actividades": ok({"actividades": [{"codigo": c["actividad"][0], "descripcion": c["actividad"][1]}]}),
        "socios": ok({"Socios": socios_api if c["socios_estado"] == "ok" else []}),
        "representantes": ok({"representantes": [rep_d]}),
        "carpeta_tributaria": ok({"Datos del Contribuyente": {
            "Actividades Económicas": {c["actividad"][0]: c["actividad"][1], "Giro": c["rubro"].upper()},
            "Categoría tributaria": "Primera Categoría", "Fecha de Inicio de Actividades": c["inicio"],
            "Observaciones tributarias": c["observaciones_sii"], "Sucursales": []}}),
        "resumen_mensual": ok({"data": resumen}),
        "consolidado": ok({"total_purchases": str(total_compras), "total_sales": str(total_fact), "total_gross_profit": 0}),
        "docs_venta": ok({"facturas_ventas": []}),
        "docs_compra": ok({"facturas_compras": docs_compra}),
        "clientes": ok({"customer": [{"Razon Social": n, "RUT": r, "dv_RUT": d, "Monto_total_vendido": str(int(total_fact * s))}
                                     for r, d, n, s in clientes]}),
        "proveedores": ok({"supplier": [{"Razon Social": n, "RUT": r, "dv_RUT": d, "Monto total comprado": str(int(total_compras * s))}
                                        for r, d, n, s in proveedores]}),
        "monto_cedido": ok({"Monto cedido": str(int(sum(f["dec"] for f in filas) * c["cedido"])), "monto_cedido": str(int(sum(f["dec"] for f in filas) * c["cedido"]))}),
        "nc_ventas": ok({"porcentaje_nota_credito_sobre_ventas_totales": c["nc"]}),
        "reclamadas_ventas": ok({"%_factura_reclamada_sobre_venta": c["reclamadas"]}),
        "monto_pagar_30": ok({"monto_pagar": str(int(total_compras / max(1, len(filas)) * 0.55))}),
        "tgr_deuda": ok({"tgr_certificate_debt_agreements": ([{"total": c["tgr_deuda"], "has_tgr_agreement": False, "formulario": "29"}]
                                                              if c["tgr_deuda"] else [])}),
        "tgr_convenios": ok({"tgr_agreements": ([{"estado": "VIGENTE", "overdue_count": 2, "total": 1_500_000}]
                                                if c["tgr_convenio_atrasado"] else [])}),
    }
    fa.update(boletas)
    partes = {k: (CONECTADA if _tiene_datos(v) else VACIA) for k, v in fa.items() if k not in ("estado", "enrolada_ahora")}
    guardar("fa", resultado(CONECTADA, fa, desde=desde.isoformat(), hasta="2026-11-30", partes=partes))

    contrapartes = [{"id": "C-boletas", "tipo": "cliente", "id_fiscal": None, "nombre": "Ventas con boleta"}]
    contrapartes += [{"id": f"C-{r}", "tipo": "cliente", "id_fiscal": f"{r}-{d}", "nombre": n} for r, d, n, _ in clientes]
    contrapartes += [{"id": f"P-{r}", "tipo": "proveedor", "id_fiscal": f"{r}-{d}", "nombre": n} for r, d, n, _ in proveedores]
    guardar("erp", resultado(CONECTADA, {
        "adaptador": "mock-modelo-comun",
        "empresa": {"id_fiscal": f"{RUT}-{DV}", "pais": "CL", "razon_social": RZ, "actividad": c["actividad"][0], "inicio": c["inicio"]},
        "contrapartes": contrapartes, "documentos": erp_docs, "pagos": erp_pagos,
        "cuentas": [{"id": "caja", "tipo": "caja", "saldo": c["caja"], "moneda": "CLP", "conciliado": False},
                    {"id": "banco", "tipo": "banco", "saldo": c["banco"], "moneda": "CLP", "conciliado": True}],
        "movimientos": erp_movs,
    }, desde=desde.isoformat(), hasta="2026-11-30"))

    # Croma
    nombres = [(RZ, "razon_social"), (rep_nombre.replace("Ñ", "N"), "representante")]
    for s in c["socios"]:
        nombres.append(((" ".join(x for x in s[2:5] if x) if s[2] else s[5]).replace("Ñ", "N"), "socio"))
    busquedas = []
    for nombre, rol in nombres:
        for tipo in ("sancion_cmf", "sentencia_civil", "sentencia_laboral", "cobranza_laboral"):
            b = {"nombre": nombre, "rol": rol, "tipo": tipo, "estado": "consultada", "resultados": []}
            if tipo == "sancion_cmf" and nombre in c["sanciones"]:
                parte = nombre if c["sanciones"][nombre] == "exacta" else nombre + " Y OTROS"
                b["resultados"] = [{"id": f"2025{abs(hash(nombre)) % 10**9}", "resolution_number": "5120", "issued_at": "2025-10-01",
                                    "year": 2025, "subject": f"APLICA SANCIÓN A {parte}", "kind": "sanction", "party": parte,
                                    "document_url": None, "source_document_url": "https://www.cmfchile.cl/"}]
            if c["sentencias"].get(nombre) == tipo:
                b["resultados"] = [{"id": f"C-{abs(hash(nombre + tipo)) % 10**6}-2025", "rol": f"C-{rnd.randint(1000, 9999)}-2025",
                                    "ruling_date": "2025-08-12", "court": "1º Juzgado Civil de Santiago",
                                    "case_title": f"BANCO X CON {nombre}", "outcome": "acoge demanda"}]
            busquedas.append(b)
    guardar("cr", resultado(CONECTADA, {"busquedas": busquedas}, partes={f"{b['rol']}:{b['tipo']}": CONECTADA for b in busquedas}))


# ---------------- Casos ----------------
# esperado: lo que diría un analista de crédito humano mirando el caso (no lo que dice el modelo).
CASOS = []


def caso(id_, rz, rut, grupo, esperado, por_que, **perillas):
    slug = id_
    c = base(slug=slug, rz=rz, rut=rut[:-2], dv=rut[-1], semilla=len(CASOS) + 7, **perillas)
    CASOS.append({"slug": slug, "razon_social": rz, "rut": rut, "grupo": grupo, "esperado": esperado, "por_que": por_que,
                  "perillas": {k: v for k, v in perillas.items()}})
    generar(c)


SOCIOS_SANCIONADO = [("13444555", "6", "JORGE", "PAREDES", "LILLO", None, 60.0),
                     ("76654321", "0", None, None, None, "INVERSIONES COSTA AZUL SPA", 40.0)]


def armar():
    # --- verdes ---
    caso("ferreteria-el-perno", "FERRETERIA EL PERNO SPA", "76100200-1", "verde", {"semaforo": "verde"},
         "vende 12 M al mes estable, pide 10 M a 36 meses, todo cuadra", rubro="ferreteria",
         actividad=("475201", "VENTA AL POR MENOR DE ARTICULOS DE FERRETERIA"))
    caso("clinica-dental-sonrisa", "CLINICA DENTAL SONRISA LTDA", "76100300-2", "verde", {"semaforo": "verde"},
         "servicios con buen margen, deuda baja y cuota holgada", rubro="salud", ventas_mes=18_000_000, costo_ventas=0.30,
         fijos=6_000_000, monto=15_000_000, plazo=36, deuda=8_000_000, cuota_vigente=350_000,
         actividad=("862010", "SERVICIOS DE ODONTOLOGIA"))
    caso("distribuidora-los-andes", "DISTRIBUIDORA LOS ANDES SPA", "76100400-3", "verde", {"semaforo": "verde"},
         "mayorista grande que crece 15 % y pide poco frente a lo que vende", rubro="distribucion", ventas_mes=60_000_000,
         crecimiento=0.15, costo_ventas=0.78, fijos=7_000_000, monto=30_000_000, plazo=24, destino="inversion",
         garantia=(45_000_000, "hipoteca"), actividad=("463000", "VENTA AL POR MAYOR DE ALIMENTOS"))
    # --- amarillos (una sola alerta cada uno) ---
    caso("cafeteria-carla", "CAFETERIA DONDE CARLA SPA", "76200100-4", "amarillo", {"semaforo": "amarillo", "disparadores": ["T2"]},
         "caso del demo: Carla dice vender 8 M al mes, Payku muestra 5,5 M y el SII 5,5 M; su ERP infla las ventas a 8 M",
         rubro="gastronomia", ventas_mes=5_500_000, payku_vs_sii=1.0, erp_vs_real=8 / 5.5, costo_ventas=0.38, fijos=2_300_000,
         monto=6_000_000, plazo=24, actividad=("561000", "RESTAURANTES Y CAFETERIAS"),
         socios=[("17222333", "4", "CARLA", "FUENTES", "DIAZ", None, 100.0)])
    caso("taller-mecanico-un-cliente", "TALLER MECANICO RUTA 5 LTDA", "76200200-5", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T9"]}, "el 65 % de lo que factura es a una sola empresa de buses",
         rubro="taller", clientes_top=[0.65, 0.15, 0.10], actividad=("452001", "MANTENIMIENTO DE VEHICULOS"))
    caso("constructora-factoring", "CONSTRUCTORA PIEDRA ROJA SPA", "76200300-6", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T8"]}, "cede a factoring el 45 % de sus facturas",
         rubro="construccion", cedido=0.45, ventas_mes=25_000_000, costo_ventas=0.65, fijos=5_000_000, monto=15_000_000,
         actividad=("433000", "TERMINACION DE EDIFICIOS"))
    caso("restaurante-deuda-tgr", "RESTAURANTE EL FOGON LTDA", "76200400-7", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T6"]}, "debe 3,2 M a la Tesorería sin convenio",
         rubro="gastronomia", tgr_deuda=3_200_000, costo_ventas=0.40, actividad=("561000", "RESTAURANTES"))
    caso("imprenta-paga-tarde", "IMPRENTA LA PRENSA SPA", "76200500-8", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T7"]}, "paga con 42 días de atraso el 40 % de sus facturas",
         rubro="imprenta", atraso_prov=0.40, actividad=("181100", "ACTIVIDADES DE IMPRESION"))
    caso("boutique-cae-ventas", "BOUTIQUE ALMENDRA SPA", "76200600-9", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T4"]}, "el último trimestre vendió 45 % menos",
         rubro="vestuario", caida_ultimo_trimestre=0.55, actividad=("477101", "VENTA DE PRENDAS DE VESTIR"))
    caso("botilleria-compras-ocultas", "BOTILLERIA LA ESQUINA LTDA", "76200700-0", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T3"]}, "30 % de sus compras en el SII no aparecen en su ERP",
         rubro="comercio", compras_sin_erp=0.30, actividad=("472200", "VENTA DE BEBIDAS ALCOHOLICAS"))
    caso("verduleria-cobra-mas-que-declara", "VERDULERIA DON PANCHO SPA", "76200800-1", "amarillo",
         {"semaforo": "amarillo", "disparadores": ["T1"]}, "cobra por Payku 30 % más de lo que declara al SII todo el año",
         rubro="comercio", payku_vs_sii=1.30, declara_vs_real=0.75, actividad=("472101", "VENTA DE FRUTAS Y VERDURAS"))
    # --- rojos ---
    caso("socio-sancionado-40", "COMERCIAL PAREDES SPA", "76300100-2", "rojo", {"semaforo": "rojo"},
         "un socio con 40 % (persona jurídica) tiene sanción de la CMF exacta; en un banco esto es rechazo o comité",
         socios=SOCIOS_SANCIONADO, sanciones={"INVERSIONES COSTA AZUL SPA": "exacta"})
    caso("kyc-fallido", "SERVICIOS INTEGRALES NORTE SPA", "76300200-3", "rojo", {"semaforo": "rojo", "compuerta": "G1"},
         "la identidad del representante no se pudo verificar", kyc_ok=False)
    caso("representante-no-vigente", "LOGISTICA SUR EXPRESS SPA", "76300300-4", "rojo", {"semaforo": "rojo", "compuerta": "G1"},
         "quien firma ya no es representante legal según el SII", rep_vigente=False)
    caso("empresa-nueva-4-meses", "STARTUP CHILE DIGITAL SPA", "76300400-5", "rojo", {"semaforo": "rojo", "compuerta": "G3"},
         "solo 4 meses de historia", meses_activos=4, inicio="2026-08-01")
    caso("pide-demasiado", "MINIMARKET LA ESTRELLA LTDA", "76300500-6", "rojo", {"semaforo": "rojo", "disparadores": ["T10"]},
         "vende 6 M al mes con margen chico y pide 80 M a 24 meses: la cuota es más que todo su flujo",
         ventas_mes=6_000_000, costo_ventas=0.72, fijos=1_300_000, monto=80_000_000, plazo=24)
    caso("margen-negativo", "AGRICOLA LOS PEUMOS LTDA", "76300600-7", "rojo", {"semaforo": "rojo", "disparadores": ["T10"]},
         "compra más de lo que vende (costo 105 %) y aun así pide crédito", costo_ventas=1.05,
         actividad=("011100", "CULTIVO DE CEREALES"))
    caso("sin-socios-visibles", "HOLDING OPACO SPA", "76300700-8", "rojo", {"semaforo": "rojo", "compuerta": "G2"},
         "el SII no muestra socios: no se puede hacer KYB", socios_estado="vacio")
    # --- bordes ---
    caso("borde-socio-sancionado-12", "PASTELERIA DULCE HOGAR SPA", "76400100-9", "borde", {"semaforo": "no verde"},
         "igual a la ferretería sana pero un socio con 12 % está sancionado por la CMF (el 'wow' del demo)",
         socios=[("13444555", "6", "JORGE", "PAREDES", "LILLO", None, 88.0),
                 ("76654321", "0", None, None, None, "INVERSIONES COSTA AZUL SPA", 12.0)],
         sanciones={"INVERSIONES COSTA AZUL SPA": "exacta"})
    caso("borde-homonimo", "PANADERIA SAN JUAN SPA", "76400200-0", "borde", {"semaforo": "verde o amarillo, con aviso de homónimo"},
         "la sanción es de un nombre parecido, no idéntico: no debería castigar como si fuera cierta",
         sanciones={"ANA SOTO VERA": "parecida"})
    caso("borde-sin-monto", "TRANSPORTES RAPIDO LTDA", "76400300-1", "borde", {"semaforo": "amarillo", "disparadores": ["T11"]},
         "no dijo cuánto pide ni para qué", monto=None, plazo=None, destino=None)
    caso("borde-sin-payku", "FERRETERIA SIN PAYKU SPA", "76400400-2", "borde", {"semaforo": "amarillo", "disparadores": ["T12"]},
         "no conectó Payku (vacío)", fuentes_estado={"PK": VACIA})
    caso("borde-fapro-caido", "COMERCIAL SIN SII LTDA", "76400500-3", "borde", {"semaforo": "no verde"},
         "la conexión al SII falló (timeout): sin SII no hay socios ni ventas verificadas", fuentes_estado={"FA": FALLIDA})
    caso("borde-meses-sin-ventas", "HELADERIA POLAR SPA", "76400600-4", "borde", {"semaforo": "amarillo", "disparadores": ["T5"]},
         "estacional: 3 meses de invierno sin ventas", meses_cero=[7, 8, 9], rubro="gastronomia")
    caso("borde-mes-pico", "JUGUETERIA NAVIDAD SPA", "76400700-5", "borde", {"semaforo": "amarillo", "disparadores": ["T5"]},
         "un mes vende 5 veces lo normal", multiplicador_mes={12: 5.0})
    caso("borde-plazo-1-mes", "MUEBLES EL ROBLE LTDA", "76400800-6", "borde", {"semaforo": "rojo o amarillo, sin caerse"},
         "pide 10 M a pagar en 1 mes", plazo=1)
    caso("borde-monto-cero", "ARTESANIAS DEL SUR SPA", "76400900-7", "borde", {"semaforo": "sin caerse"},
         "monto solicitado 0", monto=0)
    caso("borde-ventas-cero", "EMPRESA DORMIDA SPA", "76401000-8", "borde", {"semaforo": "rojo"},
         "inscrita pero sin ventas en 12 meses", meses_cero=list(range(13)), payku_vs_sii=0.0)
    caso("borde-subdeclara-y-payku-igual", "ALMACEN DOÑA ROSA SPA", "76401100-9", "borde",
         {"semaforo": "amarillo", "disparadores": ["T1", "T2"]},
         "declara al SII 60 % de lo real; Payku y ERP muestran lo real (fraude tributario típico)",
         declara_vs_real=0.6, payku_vs_sii=1.1 / 0.6 * 0.6, erp_vs_real=1.0)
    caso("borde-nombre-con-enie", "PEÑALOLÉN CAFÉ & CÍA LTDA", "76401200-K", "borde", {"semaforo": "verde"},
         "razón social con ñ, tildes y &; RUT con K", socios=[("12345678", "K", "MARÍA JOSÉ", "PEÑA", "NÚÑEZ", None, 100.0)])

    with open(os.path.join(AQUI, "casos.json"), "w") as f:
        json.dump(CASOS, f, ensure_ascii=False, indent=1)
    print(f"{len(CASOS)} pymes escritas en {SALIDA}")


if __name__ == "__main__":
    armar()
