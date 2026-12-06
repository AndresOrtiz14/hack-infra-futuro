import os, sys, random
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G05", "e")

FRAC = 0.30


def ensucia(lista, clave_fecha, clave_monto, sem, frac=FRAC, modo="mixto"):
    """Deja ~frac de las filas sin fecha o con monto null (determinista por semilla). Devuelve cuántas tocó."""
    rng = random.Random(sem)
    idx = rng.sample(range(len(lista)), int(len(lista) * frac))
    for k, i in enumerate(sorted(idx)):
        fila = lista[i]
        if modo == "fecha" or (modo == "mixto" and k % 2 == 0):
            if clave_fecha in fila:
                fila[clave_fecha] = None if k % 4 else ""
        else:
            if clave_monto in fila:
                fila[clave_monto] = None
    return len(idx)


def sucio_fa(d, sem, frac=FRAC):
    c = d["crudo"]
    rng = random.Random(sem)
    filas = c["resumen_mensual"]["data"]["data"]
    for i in rng.sample(range(len(filas)), int(len(filas) * frac)):
        if i % 2:
            filas[i]["periodo"] = None
        else:
            filas[i]["total_neto"] = None
            filas[i]["monto_neto"] = None
    bol = sorted(k for k in c if k.startswith("boletas_") and isinstance(c[k].get("data"), list) and c[k]["data"])
    for i in rng.sample(range(len(bol)), max(1, int(len(bol) * frac))):
        for f in c[bol[i]]["data"]:
            f["monto_neto"] = None
            f["monto_total"] = None


def sucio_pk(d, sem, frac=FRAC):
    ensucia(d["crudo"]["transacciones"], "created_at", "amount", sem, frac)


def sucio_erp(d, sem, frac=FRAC):
    c = d["crudo"]
    ensucia(c["documentos"], "fecha", "neto", sem, frac)
    ensucia(c["pagos"], "fecha", "monto", sem + 1, frac)
    ensucia(c["movimientos"], "fecha", "monto", sem + 2, frac)


def sucio_ba(d, sem, frac=FRAC):
    ensucia(d["crudo"]["movimientos"], "post_date", "amount", sem, frac)


def defecto(fuente, campo, detalle, tipo="valor_imposible"):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


# 1: restaurante, 30 % basura en Payku, ERP y banco
r = base.copiar_base("B06", "G05", "e", 1, "basura-30pct-pk-erp-banco")
c = r["carpeta"]
base.mutar(c, "PK", lambda d: sucio_pk(d, 51))
base.mutar(c, "ERP", lambda d: sucio_erp(d, 52))
base.mutar(c, "BA", lambda d: sucio_ba(d, 53))
base.escribir_meta(r, complejidad="alta",
    descripcion="B06 con ~30 % de las filas de Payku, ERP (documentos, pagos, movimientos) y banco sin fecha o con monto null.",
    defectos=[defecto("PK", "transacciones[].created_at|amount", "30 % de las transacciones sin fecha o con monto null"),
              defecto("ERP", "documentos|pagos|movimientos", "30 % de las filas sin fecha o con monto null"),
              defecto("BA", "movimientos[].post_date|amount", "30 % de los movimientos sin fecha o con monto null")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "tres fuentes con casi un tercio de basura: no calificar, o al menos advertir que las ventas y la caja están subestimadas"})

# 2: servicios TI grande, 30 % basura en el SII (resumen mensual y boletas) y en el ERP
r = base.copiar_base("B08", "G05", "e", 2, "basura-30pct-sii-erp")
c = r["carpeta"]
base.mutar(c, "FA", lambda d: sucio_fa(d, 61))
base.mutar(c, "ERP", lambda d: sucio_erp(d, 62))
base.escribir_meta(r, complejidad="alta",
    descripcion="B08 con ~30 % de las filas del resumen mensual del SII sin periodo o con total null, boletas con monto null y 30 % de basura en el ERP.",
    defectos=[defecto("FA", "resumen_mensual.data.data[].periodo|total_neto", "30 % de las filas sin periodo o con monto null"),
              defecto("FA", "boletas_AAAAMM.data.monto_neto", "30 % de los meses de boletas con monto null"),
              defecto("ERP", "documentos|pagos|movimientos", "30 % de las filas sin fecha o con monto null")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "las ventas declaradas quedan agujereadas y el ERP no las respalda: no calificar o advertir fuerte"})

# 3: construcción, basura solo en el ERP pero en todas sus tablas (el resto de las fuentes limpio)
r = base.copiar_base("B09", "G05", "e", 3, "basura-30pct-solo-erp")
c = r["carpeta"]
base.mutar(c, "ERP", lambda d: sucio_erp(d, 71))
base.escribir_meta(r, complejidad="alta",
    descripcion="B09 con ~30 % de documentos, pagos y movimientos del ERP sin fecha o con monto null; SII, Payku y banco limpios.",
    defectos=[defecto("ERP", "documentos|pagos|movimientos", "30 % de las filas sin fecha o con monto null")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "las demás fuentes sirven de contraste: calificar con alerta de que el ERP no es confiable (cuentas por cobrar y compras inciertas)"})

# 4: almacén grande, banco y Payku con 30 % basura (caja y cobros), SII limpio
r = base.copiar_base("B02", "G05", "e", 4, "basura-30pct-banco-pk")
c = r["carpeta"]
base.mutar(c, "BA", lambda d: sucio_ba(d, 81))
base.mutar(c, "PK", lambda d: sucio_pk(d, 82))
base.escribir_meta(r, complejidad="alta",
    descripcion="B02 con ~30 % de los movimientos del banco y de las transacciones Payku sin fecha o con monto null; SII y ERP limpios.",
    defectos=[defecto("BA", "movimientos[].post_date|amount", "30 % de los movimientos sin fecha o con monto null"),
              defecto("PK", "transacciones[].created_at|amount", "30 % de las transacciones sin fecha o con monto null")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "la caja y los cobros no se pueden reconstruir; el SII y el ERP permiten calificar con alerta"})

# 5: ferretería grande, 30 % de basura en TODAS las fuentes de datos
r = base.copiar_base("B05", "G05", "e", 5, "basura-30pct-todas-las-fuentes")
c = r["carpeta"]
base.mutar(c, "PK", lambda d: sucio_pk(d, 91))
base.mutar(c, "ERP", lambda d: sucio_erp(d, 92))
base.mutar(c, "BA", lambda d: sucio_ba(d, 93))
base.mutar(c, "FA", lambda d: sucio_fa(d, 94))
base.escribir_meta(r, complejidad="alta",
    descripcion="B05 con ~30 % de basura (sin fecha o monto null) en Payku, ERP, banco y SII a la vez: no queda una fuente limpia para contrastar.",
    defectos=[defecto("varias", "PK|ERP|BA|FA", "30 % de las filas sin fecha o con monto null en las cuatro fuentes con datos")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin fuente limpia que contraste: no se debe calificar"})
