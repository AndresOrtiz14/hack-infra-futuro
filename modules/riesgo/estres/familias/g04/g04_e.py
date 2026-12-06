import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G04", "e")


def pto(n):
    return f"{int(n):,}".replace(",", ".")


def dmy(s):
    """'2026-03-05...' -> '05-03-2026'."""
    s = str(s)
    return f"{s[8:10]}-{s[5:7]}-{s[:4]}"


def ymd_barra(s):
    return str(s)[:10].replace("-", "/") + str(s)[10:]


def def_(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


def dec_set(c, **kv):
    base.mutar(c, "DEC", lambda d: d["crudo"].update(kv))


# 1: restaurante con DEC, KYC y Payku mal tipados a la vez
r = base.copiar_base("B06", "G04", "e", 1, "dec-kyc-pk-mezcla")
c = r["carpeta"]
dec_set(c, monto_solicitado=pto(12_000_000), plazo_meses="24 meses", deuda_financiera="$" + pto(4_000_000),
        cuotas_vigentes_mes="360.000,00")
base.mutar(c, "KYC", lambda d: d["crudo"].__setitem__("kyc_ok", "true"))


def pk(d):
    for t in d["crudo"]["transacciones"]:
        t["amount"] = pto(t["amount"]) if isinstance(t.get("amount"), (int, float)) else t.get("amount")
        if t.get("nullify") is None:
            t["nullify"] = "null"
base.mutar(c, "PK", pk)
base.escribir_meta(r, complejidad="alta", descripcion="B06 con cuatro montos de DEC en formatos distintos (puntos, '$', coma, '24 meses'), kyc_ok 'true' y amount de todo Payku como texto con puntos, nullify 'null'.",
                   defectos=[def_("formato_monto", "DEC", "monto_solicitado", "texto con puntos de miles"),
                             def_("tipo_invalido", "DEC", "plazo_meses", "'24 meses' como texto"),
                             def_("formato_monto", "DEC", "deuda_financiera", "'$4.000.000' con signo peso"),
                             def_("formato_monto", "DEC", "cuotas_vigentes_mes", "'360.000,00' mezcla puntos y coma"),
                             def_("tipo_invalido", "KYC", "kyc_ok", "'true' como texto"),
                             def_("formato_monto", "PK", "transacciones[].amount", "monto como texto con puntos"),
                             def_("tipo_invalido", "PK", "transacciones[].nullify", "'null' como texto en vez de None")],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no debe caer con ValueError ni tomar 'null' como anulación; normalizar y avisar cuántos campos se corrigieron, o bloquear con motivo"})

# 2: construcción con ERP en forma de producción (movimientos del banco dentro) y fechas/montos texto
r = base.copiar_base("B09", "G04", "e", 2, "erp-forma-produccion-banco")
c = r["carpeta"]


def erp(d):
    cr = d["crudo"]
    movs = []
    for m in cr["movimientos"]:
        movs.append({"id": f"mov_erp_{len(movs)}", "object": "movement", "amount": m["monto"], "currency": "CLP",
                     "description": str(m["concepto"]).upper(), "post_date": m["fecha"] + "T00:00:00.000Z",
                     "transaction_date": m["fecha"], "pending": False, "sender_account": None})
    cr["movimientos"] = movs
    for doc in cr["documentos"]:
        doc["fecha"] = dmy(doc["fecha"])
        doc["neto"] = str(doc["neto"]).replace(".", ",") + ",0"
base.mutar(c, "ERP", erp)
base.escribir_meta(r, complejidad="alta", descripcion="B09 con el ERP en forma de producción: movimientos con la forma del banco (amount, description, post_date, sin fecha/monto/concepto), fechas de documentos DD-MM-AAAA y neto como texto con coma.",
                   defectos=[def_("forma_produccion", "ERP", "movimientos", "movimientos con claves del banco (amount/post_date/description) en vez de fecha/monto/concepto"),
                             def_("formato_fecha", "ERP", "documentos[].fecha", "DD-MM-AAAA"),
                             def_("formato_monto", "ERP", "documentos[].neto", "texto con coma decimal '123456,0'")],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ERP sin fechas ni montos legibles: no debe dar caja o ventas ERP en cero en silencio; avisar que el ERP no se pudo leer"})

# 3: servicios TI grande con monto 'inf' en DEC y banco/FA con textos
r = base.copiar_base("B08", "G04", "e", 3, "inf-banco-texto-fa-nd")
c = r["carpeta"]
dec_set(c, monto_solicitado="inf", plazo_meses="dos años")


def ba(d):
    for m in d["crudo"]["movimientos"]:
        m["amount"] = "$" + pto(abs(m["amount"])) if m["amount"] >= 0 else "-$" + pto(abs(m["amount"]))
        m["post_date"] = 1_700_000_000_000
base.mutar(c, "BA", ba)


def fa(d):
    for f in d["crudo"]["resumen_mensual"]["data"]["data"]:
        f["total_neto"] = "N/D"
base.mutar(c, "FA", fa)
base.escribir_meta(r, complejidad="alta", descripcion="B08 con monto_solicitado 'inf', plazo 'dos años', banco con montos '$1.234' y post_date epoch en ms constante, y total_neto 'N/D' en todo el resumen mensual del SII.",
                   defectos=[def_("valor_imposible", "DEC", "monto_solicitado", "'inf' parsea como infinito"),
                             def_("tipo_invalido", "DEC", "plazo_meses", "'dos años' en palabras"),
                             def_("formato_monto", "BA", "movimientos[].amount", "texto con '$' y puntos"),
                             def_("formato_fecha", "BA", "movimientos[].post_date", "epoch en ms, el mismo en todos"),
                             def_("tipo_invalido", "FA", "resumen_mensual.total_neto", "'N/D' en todas las filas")],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "monto infinito y SII sin ventas legibles: no se debe calificar; nada de NaN ni puntaje"})

# 4: ferretería grande con fechas en cuatro formatos distintos por fuente
r = base.copiar_base("B05", "G04", "e", 4, "fechas-cuatro-formatos")
c = r["carpeta"]


def pkf(d):
    for t in d["crudo"]["transacciones"]:
        t["created_at"] = ymd_barra(t["created_at"])
        if (t.get("payment") or {}).get("deposit_date"):
            t["payment"]["deposit_date"] = dmy(t["payment"]["deposit_date"])
base.mutar(c, "PK", pkf)


def erpf(d):
    for doc in d["crudo"]["documentos"]:
        doc["fecha"] = dmy(doc["fecha"])
        if doc.get("vencimiento"):
            doc["vencimiento"] = dmy(doc["vencimiento"])
    for m in d["crudo"]["movimientos"]:
        m["fecha"] = dmy(m["fecha"])
base.mutar(c, "ERP", erpf)


def baf(d):
    for m in d["crudo"]["movimientos"]:
        m["post_date"] = m["post_date"][:10].replace("-", "")
        if m.get("transaction_date"):
            m["transaction_date"] = dmy(m["transaction_date"])
base.mutar(c, "BA", baf)
dec_set(c, cuotas_vigentes_mes="2.400.000 CLP")
base.escribir_meta(r, complejidad="alta", descripcion="B05 con fechas en formatos distintos por fuente: Payku AAAA/MM/DD y depósito DD-MM-AAAA, ERP DD-MM-AAAA, banco AAAAMMDD y DD-MM-AAAA; cuotas_vigentes_mes '2.400.000 CLP'.",
                   defectos=[def_("formato_fecha", "PK", "created_at", "AAAA/MM/DD HH:MM:SS"),
                             def_("formato_fecha", "PK", "payment.deposit_date", "DD-MM-AAAA"),
                             def_("formato_fecha", "ERP", "documentos/movimientos fecha", "DD-MM-AAAA"),
                             def_("formato_fecha", "BA", "post_date", "AAAAMMDD sin separadores"),
                             def_("formato_fecha", "BA", "transaction_date", "DD-MM-AAAA"),
                             def_("formato_monto", "DEC", "cuotas_vigentes_mes", "'2.400.000 CLP' con sufijo")],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "meses que no se pueden fechar no deben contarse como historia corta ni como cero ventas sin avisar; la cuota con sufijo no puede quedar en 0"})

# 5: almacén grande con tipos imposibles (listas, bool, None, diccionarios) en varias fuentes
r = base.copiar_base("B02", "G04", "e", 5, "tipos-imposibles-varias")
c = r["carpeta"]
dec_set(c, monto_solicitado=[48_000_000], deuda_financiera=True, plazo_meses=None, destino_fondos=7)
base.mutar(c, "KYC", lambda d: d["crudo"].__setitem__("kyc_ok", "sí"))


def pk5(d):
    for i, t in enumerate(d["crudo"]["transacciones"]):
        if i % 2 == 0:
            t["amount"] = {"valor": t["amount"], "moneda": "CLP"}
        t["status"] = ["success"] if i % 5 == 0 else t["status"]
base.mutar(c, "PK", pk5)


def erp5(d):
    for m in d["crudo"]["movimientos"]:
        if m["monto"] < 0:
            m["monto"] = None
        m["concepto"] = 0
base.mutar(c, "ERP", erp5)
base.escribir_meta(r, complejidad="alta", descripcion="B02 con tipos imposibles: monto_solicitado lista, deuda True, plazo None, destino 7, kyc_ok 'sí', amount de Payku diccionario en la mitad, status lista en 1 de 5, montos negativos del ERP None y concepto 0.",
                   defectos=[def_("tipo_invalido", "DEC", "monto_solicitado", "lista [48000000]"),
                             def_("tipo_invalido", "DEC", "deuda_financiera", "booleano True"),
                             def_("tipo_invalido", "DEC", "plazo_meses", "None"),
                             def_("tipo_invalido", "DEC", "destino_fondos", "entero 7"),
                             def_("tipo_invalido", "KYC", "kyc_ok", "'sí' como texto"),
                             def_("tipo_invalido", "PK", "transacciones[].amount", "diccionario {valor, moneda} en la mitad"),
                             def_("tipo_invalido", "PK", "transacciones[].status", "lista en 1 de cada 5"),
                             def_("tipo_invalido", "ERP", "movimientos[].monto", "None en los egresos"),
                             def_("tipo_invalido", "ERP", "movimientos[].concepto", "entero 0")],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "solicitud ilegible (monto, plazo, destino) y fuentes con tipos imposibles: bloquear con motivo, sin TypeError ni puntaje"})
