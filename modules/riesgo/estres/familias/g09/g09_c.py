import os, sys, copy
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G09", "c")


def pk_uno_clp(r, fraccion):
    """Pone amount=1 en una fraccion de las transacciones Payku (determinista, cada k-esima)."""
    k = max(1, round(1 / fraccion))
    def f(d):
        for i, t in enumerate(d["crudo"]["transacciones"]):
            if i % k == 0:
                t["amount"] = 1
    base.mutar(r["carpeta"], "PK", f)


def pk_multiplicar(r, factor):
    def f(d):
        tx = d["crudo"]["transacciones"]
        n0 = len(tx)
        for j in range(1, factor):
            for t in tx[:n0]:
                u = copy.deepcopy(t)
                u["id"] = f"{t['id']}-{j}"
                u["order"] = u["id"]
                tx.append(u)
    base.mutar(r["carpeta"], "PK", f)


def erp_contrapartes(r, n, docs_por=1):
    """Agrega n contrapartes distintas, cada una con docs_por documentos de compra de monto chico."""
    def f(d):
        c = d["crudo"]
        base_doc = [x for x in c["documentos"] if x["tipo"] == "compra"][0]
        for i in range(n):
            cid = f"P-{80000000 + i}"
            c["contrapartes"].append({"id": cid, "tipo": "proveedor", "id_fiscal": f"{80000000 + i}-{base.dv(80000000 + i)}",
                                      "nombre": f"PROVEEDOR MASIVO {i}"})
            for j in range(docs_por):
                u = copy.deepcopy(base_doc)
                u["id"] = f"DM{i}-{j}"
                u["contraparte"] = cid
                u["neto"], u["impuesto"], u["total"] = 800, 152, 952
                u["numero_fiscal"] = str(500000 + i * docs_por + j)
                c["documentos"].append(u)
    base.mutar(r["carpeta"], "ERP", f)


def fa_compras(r, n):
    def f(d):
        L = d["crudo"]["docs_compra"]["data"]["facturas_compras"]
        modelo = L[0]
        for i in range(n):
            u = copy.deepcopy(modelo)
            u["folio"] = str(700000 + i)
            u["rut_emisor"] = str(81000000 + i % 4000)
            u["razon_social_emisor"] = f"PROVEEDOR FA {i % 4000}"
            u["monto_total_factura"] = str(1 + (i % 7) * 1000)
            L.append(u)
    base.mutar(r["carpeta"], "FA", f)


def ba_movimientos(r, n, monto=1):
    def f(d):
        M = d["crudo"]["movimientos"]
        modelo = M[0]
        for i in range(n):
            u = copy.deepcopy(modelo)
            u["id"] = f"mov_x_{i}"
            u["amount"] = monto if i % 2 == 0 else -monto
            u["description"] = f"MICROPAGO {i}"
            u["post_date"] = f"2026-{1 + i % 9:02d}-{1 + i % 27:02d}T00:00:00.000Z"
            u["transaction_date"] = u["post_date"][:10]
            M.append(u)
    base.mutar(r["carpeta"], "BA", f)


def D(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


# 1: panadería, 5.000 tx Payku y 40% de ellas de 1 CLP
r = base.nuevo_set("G09", "c", 1, "pk-5000-tx-de-1-clp", rubro="panaderia", ventas=7_000_000, pk_share=0.6,
                   n_transacciones=5_000, semilla=9031)
pk_uno_clp(r, 0.4)
base.escribir_meta(r, complejidad="media",
    descripcion="Panadería con 5.000 transacciones Payku, 4 de cada 10 de exactamente 1 CLP (microtransacciones).",
    defectos=[D("volumen", "PK", "transacciones", "5.000 transacciones en la ventana"),
              D("valor_implausible", "PK", "transacciones.amount", "unas 2.000 transacciones con amount=1")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "se califica pero con alerta: montos de 1 CLP en masa no son ventas reales (ruido o prueba de tarjeta)"})

# 2: restaurante con 3.000 contrapartes ERP de montos chicos
r = base.copiar_base("B06", "G09", "c", 2, "erp-3000-contrapartes")
erp_contrapartes(r, 3_000)
base.escribir_meta(r, complejidad="media",
    descripcion="Restaurante cuyo ERP trae 3.000 proveedores distintos con una compra de unos 950 CLP cada uno.",
    defectos=[D("volumen", "ERP", "contrapartes", "3.000 contrapartes nuevas"),
              D("volumen", "ERP", "documentos", "3.000 documentos de compra de monto chico"),
              D("valor_implausible", "ERP", "documentos.total", "compras de 952 CLP, sin reflejo en el SII ni el banco")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "concentracion de proveedores y compras del ERP quedan sin respaldo; avisar que las compras del ERP no cuadran con el SII"})

# 3: ferretería grande con 5.000 facturas de compra en FA
r = base.copiar_base("B05", "G09", "c", 3, "fa-5000-compras")
fa_compras(r, 5_000)
base.escribir_meta(r, complejidad="media",
    descripcion="Ferretería grande con 5.000 facturas de compra extra en la carpeta del SII (montos de 1 a 7.000 CLP, 4.000 proveedores).",
    defectos=[D("volumen", "FA", "docs_compra.facturas_compras", "5.000 facturas agregadas"),
              D("valor_implausible", "FA", "docs_compra.monto_total_factura", "montos de 1 a 6.001 CLP"),
              D("duplicado", "FA", "docs_compra", "proveedores repetidos (4.000 RUT para 5.000 facturas)")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "calificar con alerta: el SII y el ERP divergen en compras por volumen de facturas minusculas"})

# 4: banco con 15.000 movimientos de 1 CLP
r = base.copiar_base("B02", "G09", "c", 4, "banco-15000-micromovimientos")
ba_movimientos(r, 15_000, monto=1)
base.escribir_meta(r, complejidad="media",
    descripcion="Almacén grande con 15.000 movimientos bancarios extra de +1 / -1 CLP (microabonos y microcargos).",
    defectos=[D("volumen", "BA", "movimientos", "15.000 movimientos agregados"),
              D("valor_implausible", "BA", "movimientos.amount", "montos de +1 y -1 CLP alternados"),
              D("ventana_desalineada", "BA", "movimientos.post_date", "fechas repartidas ene-sep 2026 sin respaldo en ERP")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "no debe cambiar el flujo neto (suma cero) ni romperse; avisar del volumen y de movimientos sin respaldo"})

# 5: todo a la vez, servicios TI grande
r = base.copiar_base("B08", "G09", "c", 5, "todo-masivo-micromontos")
pk_multiplicar(r, 4)
pk_uno_clp(r, 0.5)
erp_contrapartes(r, 2_500, docs_por=2)
fa_compras(r, 3_000)
ba_movimientos(r, 6_000, monto=1)
base.escribir_meta(r, complejidad="media",
    descripcion="Servicios TI grande con Payku multiplicado por 4 (mitad de montos 1 CLP), 2.500 proveedores ERP con 5.000 compras, "
                "3.000 facturas FA chicas y 6.000 micromovimientos bancarios.",
    defectos=[D("volumen", "varias", None, "Payku x4, ERP +5.000 documentos, FA +3.000 facturas, BA +6.000 movimientos"),
              D("valor_implausible", "PK", "transacciones.amount", "la mitad de las transacciones con amount=1"),
              D("duplicado", "PK", "transacciones", "las transacciones originales repetidas 4 veces con id distinto"),
              D("valor_implausible", "ERP", "documentos.total", "compras de 952 CLP"),
              D("valor_implausible", "BA", "movimientos.amount", "+1 / -1 CLP")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "no debe caerse ni tardar sin limite; calificar con alerta fuerte de volumen y datos inconsistentes entre fuentes"})
