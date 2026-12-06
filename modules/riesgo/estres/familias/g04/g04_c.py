import os, sys, datetime
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G04", "c")


def rec(o, fn):
    """Recorre dict/list y aplica fn(dict) a cada dict."""
    if isinstance(o, dict):
        fn(o)
        for v in list(o.values()):
            rec(v, fn)
    elif isinstance(o, list):
        for v in o:
            rec(v, fn)


def ymd_barra(s):  # '2025-11-29 20:13:00' -> '2025/11/29 20:13:00'
    return s.replace("-", "/", 1).replace("-", "/", 1)


def dmy(s):  # '2025-11-28' -> '28-11-2025'
    a, m, d = s[:10].split("-")
    return f"{d}-{m}-{a}"


def epoch(s):
    return int(datetime.datetime.strptime(s[:10], "%Y-%m-%d").replace(tzinfo=datetime.timezone.utc).timestamp())


# 1: Payku con created_at 'YYYY/MM/DD' (restaurante)
r = base.copiar_base("B06", "G04", "c", 1, "pk-fechas-barra")
def f1(d):
    for t in d["crudo"]["transacciones"]:
        t["created_at"] = ymd_barra(t["created_at"])
base.mutar(r["carpeta"], "PK", f1)
base.escribir_meta(r, complejidad="media", descripcion="B06 con todos los created_at de Payku como '2025/11/29 20:13:00' (barras en vez de guiones).",
                   defectos=[{"tipo": "formato_fecha", "fuente": "PK", "campo": "transacciones[].created_at",
                              "detalle": "fecha con barras 'YYYY/MM/DD hh:mm:ss'"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no debe perder todas las ventas Payku por no parsear la fecha en silencio: normalizar o avisar"})

# 2: ERP con fechas DD-MM-YYYY y banco con post_date epoch (ferretería grande)
r = base.copiar_base("B05", "G04", "c", 2, "erp-dmy-banco-epoch")
c = r["carpeta"]
def f2e(d):
    cr = d["crudo"]
    for k in ("documentos", "pagos", "movimientos"):
        for x in cr.get(k, []):
            for campo in ("fecha", "vencimiento"):
                if isinstance(x.get(campo), str):
                    x[campo] = dmy(x[campo])
def f2b(d):
    for m in d["crudo"]["movimientos"]:
        m["post_date"] = epoch(m["post_date"])
base.mutar(c, "ERP", f2e)
base.mutar(c, "BA", f2b)
base.escribir_meta(r, complejidad="media", descripcion="B05 con fechas del ERP (documentos, pagos, movimientos) como 'DD-MM-YYYY' y post_date del banco como epoch en segundos (entero).",
                   defectos=[{"tipo": "formato_fecha", "fuente": "ERP", "campo": "documentos/pagos/movimientos.fecha",
                              "detalle": "fechas 'DD-MM-YYYY' (ambiguas con MM-DD)"},
                             {"tipo": "formato_fecha", "fuente": "BA", "campo": "movimientos[].post_date",
                              "detalle": "epoch en segundos en vez de ISO"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "dos fuentes de flujo con fechas no ISO: no calificar con flujo vacío sin avisar; no leer DD-MM como MM-DD"})

# 3: nullify como texto en Payku (panadería): 'false' en todas, 'true' en 3 anuladas
r = base.copiar_base("B03", "G04", "c", 3, "pk-nullify-texto")
def f3(d):
    ts = d["crudo"]["transacciones"]
    for i, t in enumerate(ts):
        t["nullify"] = "true" if i in (5, 17, 40) else "false"
base.mutar(r["carpeta"], "PK", f3)
base.escribir_meta(r, complejidad="media", descripcion="B03 con nullify como texto en todas las transacciones Payku: 'false' en casi todas y 'true' en 3. En Python el texto 'false' es verdadero.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "PK", "campo": "transacciones[].nullify",
                              "detalle": "booleano como texto 'true'/'false'; bool('false') es True y anularía todo"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no debe tratar todas las ventas como anuladas ni contar las anuladas como vendidas; normalizar el texto o avisar"})

# 4: tramo y nc_ventas como texto en FA (ferretería chica)
r = base.copiar_base("B04", "G04", "c", 4, "fa-tramo-nc-texto")
def f4(d):
    cr = d["crudo"]
    cr["categoria"]["data"]["tramo"] = "Tramo 5"
    cr["nc_ventas"]["data"]["porcentaje_nota_credito_sobre_ventas_totales"] = "1,2%"
    cr["reclamadas_ventas"]["data"]["%_factura_reclamada_sobre_venta"] = "0,0%"
base.mutar(r["carpeta"], "FA", f4)
base.escribir_meta(r, complejidad="media", descripcion="B04 con categoria.tramo como 'Tramo 5', nc_ventas como '1,2%' y reclamadas como '0,0%' (texto con coma y signo).",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "FA", "campo": "categoria.data.tramo",
                              "detalle": "tramo como texto 'Tramo 5' en vez de entero"},
                             {"tipo": "formato_monto", "fuente": "FA", "campo": "nc_ventas.data.porcentaje_nota_credito_sobre_ventas_totales",
                              "detalle": "porcentaje como texto '1,2%' (¿1,2 o 0,012?)"},
                             {"tipo": "formato_monto", "fuente": "FA", "campo": "reclamadas_ventas.data.%_factura_reclamada_sobre_venta",
                              "detalle": "porcentaje como texto '0,0%'"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "float('1,2%') falla: normalizar con la escala correcta o ignorar el campo con aviso; no caer ni leer 1,2 como 120 %"})

# 5: overdue_count como texto en convenio TGR atrasado (referencia propia, servicios TI)
ref = base.nueva_referencia("G04", "c", 6, "ref-convenio-tgr", rubro="servicios_ti", ventas=18_000_000,
                            tgr_convenio={"total": 6_000_000, "cuota": 250_000, "atrasado": True}, monto_rel=0.8)
r = base.copiar_referencia(ref, 5, "tgr-overdue-texto")
def f5(d):
    def h(x):
        if "overdue_count" in x:
            x["overdue_count"] = "dos cuotas"
        if "installment" in x:
            x["installment"] = "250.000"
    rec(d["crudo"], h)
base.mutar(r["carpeta"], "FA", f5)
base.escribir_meta(r, complejidad="media", descripcion="Servicios TI con convenio TGR atrasado (2 cuotas) cuyo overdue_count viene como 'dos cuotas' y la cuota como '250.000'.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "FA", "campo": "tgr_convenios.overdue_count",
                              "detalle": "conteo de cuotas atrasadas como texto no numérico 'dos cuotas'"},
                             {"tipo": "formato_monto", "fuente": "FA", "campo": "tgr_convenios.installment",
                              "detalle": "cuota con punto de miles '250.000'"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "un convenio TGR atrasado es dato de riesgo: si no se puede leer el atraso debe avisar, no asumir 0 atrasos en silencio"})
