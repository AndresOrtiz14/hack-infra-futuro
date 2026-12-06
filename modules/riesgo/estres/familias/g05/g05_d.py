import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
import copy
base.limpiar("G05", "d")


def mod_erp(fn):
    def f(d):
        fn(d["crudo"])
    return f


# 1 (media): ingreso del ERP dos veces, en el banco una (almacén grande)
def erp_ing_dos(c):
    ms = c["movimientos"]
    extra = []
    for i, m in enumerate(ms):
        if m.get("monto", 0) > 0 and m.get("concepto") == "ventas del mes":
            e = copy.deepcopy(m)
            e["referencia"] = "dup"
            extra.append(e)
    c["movimientos"] = ms + extra


r = base.copiar_base("B02", "G05", "d", 1, "erp-ingreso-doble-banco-uno")
base.mutar(r["carpeta"], "ERP", mod_erp(erp_ing_dos))
base.escribir_meta(r, complejidad="media", descripcion="B02 con cada movimiento 'ventas del mes' del ERP repetido (referencia 'dup'); el banco lo tiene una sola vez.",
                   defectos=[{"tipo": "doble_conteo", "fuente": "varias", "campo": "ERP.movimientos[]",
                              "detalle": "el mismo ingreso mensual aparece dos veces en el ERP y una en el banco"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "caja ERP no cuadra con el banco (ingresos x2): conciliar y avisar"})


# 2 (media): pagos del ERP duplicados con otro id, el banco una sola vez (panadería)
def pagos_dup(c):
    ps = c["pagos"]
    extra = []
    for i, p in enumerate(ps):
        if i % 2 == 0:
            e = copy.deepcopy(p)
            e["id"] = p["id"] + "b"
            extra.append(e)
    c["pagos"] = ps + extra


r = base.copiar_base("B03", "G05", "d", 2, "erp-pagos-doble-banco-uno")
base.mutar(r["carpeta"], "ERP", mod_erp(pagos_dup))
base.escribir_meta(r, complejidad="media", descripcion="B03 con la mitad de los pagos del ERP repetidos con otro id (misma fecha, monto y documento); el banco registra cada pago una vez.",
                   defectos=[{"tipo": "duplicado", "fuente": "ERP", "campo": "pagos[]",
                              "detalle": "pagos repetidos con id distinto: mismo documento, fecha y monto"},
                             {"tipo": "doble_conteo", "fuente": "varias", "campo": "pagos vs BA.movimientos",
                              "detalle": "el ERP muestra el doble de egresos que el banco"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "egresos ERP inflados frente al banco: deduplicar por documento-fecha-monto o avisar"})


# 3 (media): documentos de venta duplicados con otro id y mismo numero_fiscal (ferretería grande)
def docs_dup(c):
    extra = []
    for d in c["documentos"]:
        if d.get("tipo") != "compra" and d.get("numero_fiscal") is not None:
            e = copy.deepcopy(d)
            e["id"] = d["id"] + "-dup"
            extra.append(e)
    c["documentos"] = c["documentos"] + extra


r = base.copiar_base("B05", "G05", "d", 3, "erp-ventas-mismo-folio")
base.mutar(r["carpeta"], "ERP", mod_erp(docs_dup))
base.escribir_meta(r, complejidad="media", descripcion="B05 con cada factura de venta del ERP repetida con otro id pero el mismo numero_fiscal; el SII y el banco la tienen una vez.",
                   defectos=[{"tipo": "duplicado", "fuente": "ERP", "campo": "documentos[].numero_fiscal",
                              "detalle": "facturas de venta repetidas con folio idéntico e id distinto"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ventas ERP al doble de las del SII: deduplicar por folio o avisar"})


# 4 (media): Payku duplicado con otro id (mismo order, monto y hora) mientras el banco recibe una vez (restaurante)
def pk_dup_id(d):
    ts = d["crudo"]["transacciones"]
    extra = []
    for i, t in enumerate(ts):
        if i % 3 == 0:
            e = copy.deepcopy(t)
            e["id"] = t["id"] + "9"
            extra.append(e)
    d["crudo"]["transacciones"] = ts + extra


r = base.copiar_base("B06", "G05", "d", 4, "payku-doble-otro-id-banco-uno")
base.mutar(r["carpeta"], "PK", pk_dup_id)
base.escribir_meta(r, complejidad="media", descripcion="B06 con un tercio de las transacciones Payku repetidas con otro id (mismo order, monto y created_at); los depósitos del banco y las conciliaciones no cambian.",
                   defectos=[{"tipo": "duplicado", "fuente": "PK", "campo": "transacciones[].order",
                              "detalle": "mismo order, monto y hora con id distinto"},
                             {"tipo": "doble_conteo", "fuente": "varias", "campo": "PK vs BA",
                              "detalle": "Payku suma ~33 % más que lo que abona el banco"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ventas Payku no cuadran con el banco: deduplicar por order o avisar"})


# 5 (alta): Payku con 50 % duplicado y además anulado/rechazado (servicios TI grande -> restaurante para volumen Payku)
def pk_basura(d):
    ts = d["crudo"]["transacciones"]
    out = []
    for i, t in enumerate(ts):
        out.append(t)
        if i % 2 == 0:
            e = copy.deepcopy(t)
            out.append(e)
            if i % 4 == 0:
                e["nullify"] = {"status": "nullified", "date": t["created_at"]}
                e["status"] = "nullified"
            elif i % 6 == 2:
                e["status"] = "rejected"
    d["crudo"]["transacciones"] = out


r = base.copiar_base("B09", "G05", "d", 5, "payku-50-duplicado-y-anulado")
base.mutar(r["carpeta"], "PK", pk_basura)
base.escribir_meta(r, complejidad="alta", descripcion="B09 con la mitad de las transacciones Payku repetidas (mismo id); de las copias, unas quedan anuladas (nullify) y otras rechazadas, mezclando duplicado y estado.",
                   defectos=[{"tipo": "duplicado", "fuente": "PK", "campo": "transacciones[].id",
                              "detalle": "50 % de las transacciones aparece dos veces con el mismo id"},
                             {"tipo": "estado_desconocido", "fuente": "PK", "campo": "transacciones[].status",
                              "detalle": "las copias traen status nullified o rejected con el original en success"},
                             {"tipo": "doble_conteo", "fuente": "varias", "campo": "PK vs BA",
                              "detalle": "Payku muestra bastante más volumen que los abonos del banco"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ventas Payku infladas con duplicados y anuladas: deduplicar y excluir anuladas, o avisar fuerte"})
