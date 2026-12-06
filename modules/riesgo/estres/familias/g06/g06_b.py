import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G06", "b")


def dec(r, **campos):
    base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].update(campos))


def esp(aviso, nota):
    return {"excepcion": None, "aviso": aviso, "nota": nota}


# 1: monto 1.000 veces las ventas (almacén chico, ventas 3,5 M)
r = base.copiar_base("B01", "G06", "b", 1, "monto-mil-veces-ventas")
dec(r, monto_solicitado=3_500_000_000)
base.escribir_meta(r, complejidad="baja", descripcion="B01 con monto solicitado de 3.500 M CLP, 1.000 veces las ventas mensuales (3,5 M).",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "monto 1.000 veces las ventas mensuales"}],
                   esperado=esp("advertir", "monto absurdo frente a la capacidad: no calificar en silencio, alerta visible o bloqueo del monto"))

# 2: plazo 0 (panadería)
r = base.copiar_base("B03", "G06", "b", 2, "plazo-cero")
dec(r, plazo_meses=0)
base.escribir_meta(r, complejidad="baja", descripcion="B03 con plazo_meses 0 (la cuota nueva sería una división por cero).",
                   defectos=[{"tipo": "valor_imposible", "fuente": "DEC", "campo": "plazo_meses", "detalle": "plazo 0 meses"}],
                   esperado=esp("bloquear", "plazo 0 es imposible: no se puede calcular cuota; no debe calificar ni dividir por cero"))

# 3: plazo 1 mes (ferretería chica)
r = base.copiar_base("B04", "G06", "b", 3, "plazo-un-mes")
dec(r, plazo_meses=1)
base.escribir_meta(r, complejidad="baja", descripcion="B04 con plazo de 1 mes: la cuota nueva es todo el monto en un mes.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "plazo_meses", "detalle": "plazo 1 mes"}],
                   esperado=esp("advertir", "plazo legal pero implausible para un crédito pyme: calificar con alerta; el DSCR sale extremo"))

# 4: plazo 600 meses (servicios TI chica)
r = base.copiar_base("B07", "G06", "b", 4, "plazo-600-meses")
dec(r, plazo_meses=600)
base.escribir_meta(r, complejidad="baja", descripcion="B07 con plazo de 600 meses (50 años).",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "plazo_meses", "detalle": "plazo 600 meses"}],
                   esperado=esp("advertir", "plazo de 50 años infla artificialmente el DSCR: avisar que la cuota sale subestimada"))


# 5: costo (compras) mayor que ventas (restaurante, ventas 12 M)
r = base.copiar_base("B06", "G06", "b", 5, "costo-mayor-que-ventas")


def inflar(d):
    for x in d["crudo"]["documentos"]:
        if x.get("tipo") == "compra":
            for k in ("neto", "impuesto", "total"):
                x[k] = int(x[k] * 4)
    for p in d["crudo"]["pagos"]:
        p["monto"] = int(p["monto"] * 4)


base.mutar(r["carpeta"], "ERP", inflar)
base.escribir_meta(r, complejidad="baja", descripcion="B06 con las compras y pagos a proveedores del ERP multiplicados por 4: el costo supera las ventas.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "ERP", "campo": "documentos[tipo=compra].neto",
                              "detalle": "costo de venta del ERP muy por encima de las ventas del SII (margen negativo)"}],
                   esperado=esp("advertir", "costo > ventas sostenido es implausible o negocio quebrado: alerta de inconsistencia con SII/banco, no calificar como normal"))
