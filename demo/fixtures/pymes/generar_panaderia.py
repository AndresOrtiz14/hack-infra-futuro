"""Genera los fixtures de la Panadería Los Aromos SpA (datos ficticios) con la forma real de cada API.

    python3 demo/fixtures/pymes/generar_panaderia.py

Historia del demo:
- Cobra por Payku ~70 % de lo que declara al SII, salvo de marzo a junio de 2026, cuando cobra
  ~130 % (T1: lo cobrado supera lo declarado).
- Ya paga el leasing de un horno: declara 6 M de deuda financiera y 180 mil al mes de cuota (sin garantía
  real para el crédito nuevo); la cuota se ve en el banco del ERP como "cuota leasing horno".
- Socios: Carolina Muñoz 58 %, Pedro Muñoz 30 % e Inversiones Del Sur SpA 12 %, sancionada por la CMF.
- Corte del expediente: 2026-12-06 (12 meses cerrados: dic-2025 a nov-2026).
"""
from __future__ import annotations

import json
import os
import random
import sys
from datetime import date, timedelta

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(RAIZ, "modules"))
from riesgo.obtencion.fapro import _tiene_datos  # noqa: E402
from riesgo.obtencion.fuente import CONECTADA, VACIA, resultado  # noqa: E402

SLUG = "panaderia-los-aromos"
RUT, DV = "77123456", "7"
RZ = "PANADERIA LOS AROMOS SPA"
CORTE = date(2026, 12, 6)
DESDE, HASTA = date(2025, 11, 1), date(2026, 11, 30)
MESES = [(2025, 11), (2025, 12)] + [(2026, m) for m in range(1, 12)]  # 13 meses
ESTACIONAL = {1: 0.92, 2: 0.9, 3: 0.97, 4: 1.0, 5: 1.0, 6: 0.98, 7: 1.02, 8: 0.98, 9: 1.12, 10: 1.0, 11: 1.03, 12: 1.2}
MESES_T1 = {(2026, 3), (2026, 4), (2026, 5), (2026, 6)}
rnd = random.Random(42)


def declarado_neto(a: int, m: int) -> int:
    i = MESES.index((a, m))
    base = 9_000_000 * (1 + 0.06 * i / 12) * ESTACIONAL[m]
    if (a, m) in MESES_T1:
        base *= 0.72  # declara menos de lo que vende
    return int(base)


def real_neto(a: int, m: int) -> int:
    i = MESES.index((a, m))
    return int(9_000_000 * (1 + 0.06 * i / 12) * ESTACIONAL[m])


def dias_del_mes(a: int, m: int) -> int:
    return ((date(a + (m == 12), m % 12 + 1, 1)) - date(a, m, 1)).days


def guardar(nombre: str, datos: dict) -> None:
    carpeta = os.path.join(os.path.dirname(__file__), SLUG)
    os.makedirs(carpeta, exist_ok=True)
    with open(os.path.join(carpeta, f"{nombre}.json"), "w") as f:
        json.dump(datos, f, ensure_ascii=False, indent=1)


def ok(data):
    return {"status": "success", "code": 1, "data": data, "message": "Ejecución correcta"}


# ---------------- DEC y KYC ----------------
guardar("dec", resultado(CONECTADA, {"monto_solicitado": 15_000_000, "plazo_meses": 24,
                                     "destino_fondos": "inversion", "rubro": "panaderia",
                                     "deuda_financiera": 6_000_000, "cuotas_vigentes_mes": 180_000}))
guardar("kyc", resultado(CONECTADA, {"kyc_ok": True, "verificado_en": "2026-12-05",
                                     "representante": {"rut": "15678432-1", "nombre": "CAROLINA MUÑOZ ROJAS"}}))

# ---------------- Payku ----------------
transacciones, conciliaciones, tid = [], [], 500000
for a, m in MESES:
    neto_pk = declarado_neto(a, m) * (1.30 if (a, m) in MESES_T1 else 0.70)
    bruto_obj = neto_pk * 1.19
    acumulado, lote = 0, []
    while acumulado < bruto_obj:
        tid += 1
        monto = rnd.randint(25, 110) * 1000
        dia = rnd.randint(1, dias_del_mes(a, m))
        r = rnd.random()
        estado = "rejected" if r < 0.03 else "success"
        anulada = r > 0.99
        t = {"id": str(tid), "status": estado, "created_at": f"{a}-{m:02d}-{dia:02d} {rnd.randint(8, 20):02d}:{rnd.randint(0, 59):02d}:00",
             "amount": monto, "order": str(tid), "subject": "Pedido panadería",
             "payment": {"media": rnd.choice(["Webpay", "Webpay", "Mach", "Transferencia"]),
                         "deposit_date": (date(a, m, dia) + timedelta(days=2)).isoformat(), "currency": "CLP"},
             "nullify": {"status": "complete"} if anulada else None,
             "gateway_response": {"status": estado}}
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
                        desde=DESDE.isoformat(), hasta=HASTA.isoformat()))

# ---------------- Fapro (SII) ----------------
proveedores = [("76111222", "1", "MOLINO SAN JOSE SPA", 0.45), ("76333444", "K", "LACTEOS DEL VALLE LTDA", 0.25),
               ("76555666", "2", "DISTRIBUIDORA EL TRIGO SPA", 0.18), ("76777888", "3", "ENVASES SUR LTDA", 0.12)]
clientes = [("76900100", "4", "CAFE CENTRAL SPA", 0.32), ("76900200", "5", "HOTEL ARAUCO LTDA", 0.26),
            ("76900300", "6", "COLEGIO LOS ROBLES", 0.22), ("76900400", "7", "MINIMARKET DON LUCHO", 0.20)]
resumen, docs_compra, folio = [], [], 9000
erp_docs, erp_pagos, erp_movs = [], [], []
did = pid = 0
for a, m in MESES:
    dn = declarado_neto(a, m)
    facturas_venta = int(dn * 0.25)
    compras_neto = int(real_neto(a, m) * 0.52)
    resumen.append({"rut": f"{RUT}-{DV}", "company_id": "77", "operacion": "VENTA", "periodo": f"{a}{m:02d}",
                    "monto_neto": str(facturas_venta), "monto_exento": "0", "total_neto": str(facturas_venta)})
    resumen.append({"rut": f"{RUT}-{DV}", "company_id": "77", "operacion": "COMPRA", "periodo": f"{a}{m:02d}",
                    "monto_neto": str(compras_neto), "monto_exento": "0", "total_neto": str(compras_neto)})
    for rut_p, dv_p, nombre_p, share in proveedores:
        for k in range(2):
            folio += 1
            neto = int(compras_neto * share / 2)
            dia = 5 + 12 * k
            docs_compra.append({"folio": str(folio), "fecha_documento": f"{a}-{m:02d}-{dia:02d}",
                                "fecha_recepcion_sii": f"{a}-{m:02d}-{dia:02d}", "tipo_documento": "33",
                                "rut_emisor": rut_p, "dv_emisor": dv_p, "rut_deudor": RUT, "dv_deudor": DV,
                                "razon_social_emisor": nombre_p, "monto_total_factura": str(round(neto * 1.19)),
                                "fecha_de_reclamo": None, "evento_receptor": "Recibo otorgado por el receptor",
                                "estado_cesion": "0", "rut_cesionario": None, "notas_debito_asociadas": []})
            # el ERP no registró las facturas de ENVASES SUR de la segunda quincena (compra no registrada)
            if not (nombre_p == "ENVASES SUR LTDA" and k == 1):
                did += 1
                fecha = date(a, m, dia)
                venc = fecha + timedelta(days=30)
                erp_docs.append({"id": f"D{did}", "tipo": "compra", "contraparte": f"P-{rut_p}", "fecha": fecha.isoformat(),
                                 "neto": neto, "impuesto": round(neto * 0.19), "total": round(neto * 1.19),
                                 "estado": "pagado", "vencimiento": venc.isoformat(), "numero_fiscal": str(folio)})
                atraso = 42 if rnd.random() < 0.10 else rnd.randint(-5, 5)
                pago = venc + timedelta(days=atraso)
                if pago < CORTE:
                    pid += 1
                    erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"P-{rut_p}",
                                      "fecha": pago.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia",
                                      "cuenta": "banco"})
    # ventas en el ERP: lo real (incluye lo no declarado de marzo a junio), con costo
    rn = real_neto(a, m)
    for semana in range(4):
        did += 1
        neto = rn * 0.75 / 4
        erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": "C-boletas", "fecha": f"{a}-{m:02d}-{7 * semana + 7:02d}",
                         "neto": round(neto), "impuesto": round(neto * 0.19), "total": round(neto * 1.19), "estado": "pagado",
                         "vencimiento": None, "numero_fiscal": None, "costo": round(neto * 0.55)})
    for rut_c, dv_c, nombre_c, share in clientes:
        did += 1
        neto = rn * 0.25 * share
        fecha = date(a, m, 10)
        erp_docs.append({"id": f"D{did}", "tipo": "venta", "contraparte": f"C-{rut_c}", "fecha": fecha.isoformat(),
                         "neto": round(neto), "impuesto": round(neto * 0.19), "total": round(neto * 1.19), "estado": "pagado",
                         "vencimiento": (fecha + timedelta(days=30)).isoformat(), "numero_fiscal": None,
                         "costo": round(neto * 0.55)})
        cobro = fecha + timedelta(days=rnd.randint(28, 40))
        if cobro < CORTE:
            pid += 1
            erp_pagos.append({"id": f"P{pid}", "documento": f"D{did}", "contraparte": f"C-{rut_c}",
                              "fecha": cobro.isoformat(), "monto": round(neto * 1.19), "medio": "transferencia", "cuenta": "banco"})
    ingresos = round(rn * 1.19)
    egresos = [("compras", round(compras_neto * 1.19)), ("remuneraciones", 2_300_000), ("arriendo", 1_100_000),
               ("servicios basicos", 450_000), ("iva y ppm", round(dn * 0.19 * 0.45)),
               ("cuota leasing horno", 180_000)]
    erp_movs.append({"cuenta": "banco", "fecha": f"{a}-{m:02d}-28", "monto": ingresos, "concepto": "ventas del mes",
                     "referencia": None})
    for concepto, monto in egresos:
        erp_movs.append({"cuenta": "banco", "fecha": f"{a}-{m:02d}-28", "monto": -monto, "concepto": concepto,
                         "referencia": None})

boletas = {}
for a, m in MESES[1:]:
    dn = declarado_neto(a, m)
    neto_b = int(dn * 0.75)
    boletas[f"boletas_{a}{m:02d}"] = ok([{"operacion": "VENTA", "estado": "REGISTRO", "dcv_codigo": 3400000000 + m,
                                          "periodo": a * 100 + m, "tipo_documento": 39,
                                          "nombre_tipo_documento": "Total Oper. del mes Boleta Electr.",
                                          "total_documentos": neto_b // 7000, "monto_exento": 0, "monto_neto": neto_b,
                                          "iva_recuperable": round(neto_b * 0.19), "iva_uso_comun": 0,
                                          "iva_no_recuperable": 0, "monto_total": round(neto_b * 1.19)}])
total_ventas_fact = sum(int(declarado_neto(a, m) * 0.25) for a, m in MESES[1:])
fa = {
    "estado": {"status": "success", "data": {"conectada": True}},
    "enrolada_ahora": False,
    "perfil": ok({"company": {"authentication": "password", "business_name": RZ, "connected": 1, "es_mipyme": "1",
                              "rut": f"{RUT}-{DV}", "start_activities_date": "2019-03-01 00:00:00", "has_taxfolder": True}}),
    "certificado": {"status": "success", "code": "1", "data": {"estado": "VIGENTE", "certificado_vigencia": "<pdf omitido>",
                                                              "estatutos_actualizados": "<pdf omitido>"}},
    "categoria": {"status": "success", "data": {"categoria": "Pequeña Empresa", "tramo": 5, "tramo_label": "1er Rango Pequeña Empresa",
                                                "tiene_datos": True, "venta_clp": 104_000_000, "venta_uf": 2620.4}},
    "actividades": ok({"actividades": [{"codigo": "107100", "descripcion": "ELABORACION DE PRODUCTOS DE PANADERIA Y PASTELERIA"}]}),
    "socios": ok({"Socios": [
        {"rut_socio": "15678432", "dv_socio": "1", "razon_social": None, "nombres_socio": "CAROLINA", "apellido_paterno_socio": "MUÑOZ",
         "apellido_materno_socio": "ROJAS", "porcentaje_capital": "58.000", "porcentaje_utilidad": "58.000", "vigente": "1",
         "fecha_incorporacion_socio": "2019-03-01", "fecha_termino_socio": None},
        {"rut_socio": "16234987", "dv_socio": "5", "razon_social": None, "nombres_socio": "PEDRO", "apellido_paterno_socio": "MUÑOZ",
         "apellido_materno_socio": "ROJAS", "porcentaje_capital": "30.000", "porcentaje_utilidad": "30.000", "vigente": "1",
         "fecha_incorporacion_socio": "2019-03-01", "fecha_termino_socio": None},
        {"rut_socio": "76543210", "dv_socio": "8", "razon_social": "INVERSIONES DEL SUR SPA", "nombres_socio": None,
         "apellido_paterno_socio": None, "apellido_materno_socio": None, "porcentaje_capital": "12.000",
         "porcentaje_utilidad": "12.000", "vigente": "1", "fecha_incorporacion_socio": "2023-08-15", "fecha_termino_socio": None}]}),
    "representantes": ok({"representantes": [
        {"rut_representante": "15678432", "dv_representante": "1", "razon_social": None, "nombres_representante": "CAROLINA",
         "apellido_paterno_representante": "MUÑOZ", "apellido_materno_representante": "ROJAS",
         "fecha_incorporacion_representante": "2019-03-01", "fecha_termino_representante": None, "vigente": "1"}]}),
    "carpeta_tributaria": ok({"Datos del Contribuyente": {
        "Actividades Económicas": {"107100": "ELABORACION DE PRODUCTOS DE PANADERIA Y PASTELERIA", "Giro": "PANADERIA"},
        "Categoría tributaria": "Primera Categoría", "Fecha de Inicio de Actividades": "01/03/2019",
        "Observaciones tributarias": "No tiene observaciones.", "Sucursales": []}}),
    "resumen_mensual": ok({"data": resumen}),
    "consolidado": ok({"total_purchases": str(sum(int(r["total_neto"]) for r in resumen if r["operacion"] == "COMPRA")),
                       "total_sales": str(total_ventas_fact), "total_gross_profit": 0}),
    "docs_venta": ok({"facturas_ventas": []}),
    "docs_compra": ok({"facturas_compras": docs_compra}),
    "clientes": ok({"customer": [{"Razon Social": n, "RUT": r, "dv_RUT": d, "Monto_total_vendido": str(int(total_ventas_fact * s))}
                                 for r, d, n, s in clientes]}),
    "proveedores": ok({"supplier": [{"Razon Social": n, "RUT": r, "dv_RUT": d,
                                     "Monto total comprado": str(int(sum(int(x["total_neto"]) for x in resumen if x["operacion"] == "COMPRA") * s))}
                                    for r, d, n, s in proveedores]}),
    "monto_cedido": ok({"Monto cedido": "0", "monto_cedido": "0"}),
    "nc_ventas": ok({"porcentaje_nota_credito_sobre_ventas_totales": 0.012}),
    "reclamadas_ventas": ok({"%_factura_reclamada_sobre_venta": 0.0}),
    "monto_pagar_30": ok({"monto_pagar": "4850000"}),
    "tgr_deuda": ok({"tgr_certificate_debt_agreements": []}),
    "tgr_convenios": ok({"tgr_agreements": []}),
}
fa.update(boletas)
partes = {k: (CONECTADA if _tiene_datos(v) else VACIA) for k, v in fa.items() if k not in ("estado", "enrolada_ahora")}
guardar("fa", resultado(CONECTADA, fa, desde=DESDE.isoformat(), hasta=HASTA.isoformat(), partes=partes))

# ---------------- ERP (modelo común) ----------------
contrapartes = [{"id": "C-boletas", "tipo": "cliente", "id_fiscal": None, "nombre": "Ventas con boleta"}]
contrapartes += [{"id": f"C-{r}", "tipo": "cliente", "id_fiscal": f"{r}-{d}", "nombre": n} for r, d, n, _ in clientes]
contrapartes += [{"id": f"P-{r}", "tipo": "proveedor", "id_fiscal": f"{r}-{d}", "nombre": n} for r, d, n, _ in proveedores]
guardar("erp", resultado(CONECTADA, {
    "adaptador": "mock-modelo-comun",
    "empresa": {"id_fiscal": f"{RUT}-{DV}", "pais": "CL", "razon_social": RZ, "actividad": "107100", "inicio": "2019-03-01"},
    "contrapartes": contrapartes, "documentos": erp_docs, "pagos": erp_pagos,
    "cuentas": [{"id": "caja", "tipo": "caja", "saldo": 650_000, "moneda": "CLP", "conciliado": False},
                {"id": "banco", "tipo": "banco", "saldo": 7_400_000, "moneda": "CLP", "conciliado": True}],
    "movimientos": erp_movs,
}, desde=DESDE.isoformat(), hasta=HASTA.isoformat()))

# ---------------- Croma ----------------
vacio = lambda nombre, rol, tipo: {"nombre": nombre, "rol": rol, "tipo": tipo, "estado": "consultada", "resultados": []}
busquedas = []
for nombre, rol in ((RZ, "razon_social"), ("CAROLINA MUNOZ ROJAS", "representante"), ("CAROLINA MUNOZ ROJAS", "socio"),
                    ("PEDRO MUNOZ ROJAS", "socio"), ("INVERSIONES DEL SUR SPA", "socio")):
    for tipo in ("sancion_cmf", "sentencia_civil", "sentencia_laboral", "cobranza_laboral"):
        b = vacio(nombre, rol, tipo)
        if nombre == "INVERSIONES DEL SUR SPA" and tipo == "sancion_cmf":
            b["resultados"] = [{"id": "2025090512345", "resolution_number": "4471", "issued_at": "2025-09-05", "year": 2025,
                                "subject": "APLICA SANCIÓN A INVERSIONES DEL SUR SPA", "kind": "sanction",
                                "party": "INVERSIONES DEL SUR SPA", "document_url": None,
                                "source_document_url": "https://www.cmfchile.cl/"}]
        busquedas.append(b)
guardar("cr", resultado(CONECTADA, {"busquedas": busquedas},
                        partes={f"{b['rol']}:{b['tipo']}": CONECTADA for b in busquedas}))
print("fixtures escritos en", os.path.join(os.path.dirname(__file__), SLUG))
