import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G06", "a")


def ventas_fa(f):
    def fn(d):
        for x in d["crudo"]["resumen_mensual"]["data"]["data"]:
            if x["operacion"] == "VENTA":
                for k in ("monto_neto", "total_neto"):
                    x[k] = str(f(int(x[k])))
    return fn


def ventas_erp(f):
    def fn(d):
        for x in d["crudo"]["documentos"]:
            if x["tipo"] == "venta":
                for k in ("neto", "impuesto", "total"):
                    x[k] = f(x[k])
    return fn


def monto(v):
    return lambda d: d["crudo"].__setitem__("monto_solicitado", v)


# 1: ventas negativas en SII y ERP
r = base.copiar_base("B03", "G06", "a", 1, "ventas-negativas")
c = r["carpeta"]
base.mutar(c, "FA", ventas_fa(lambda v: -v))
base.mutar(c, "ERP", ventas_erp(lambda v: -v))
base.escribir_meta(r, complejidad="baja", descripcion="B03 con todas las ventas del SII y del ERP con signo negativo.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "varias", "campo": "VENTA.total_neto / documentos[venta].neto",
                              "detalle": "ventas mensuales negativas durante todo el año"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "no existen ventas netas negativas todo el año: no calificar"})

# 2: ventas 0 todo el año en SII y ERP
r = base.copiar_base("B01", "G06", "a", 2, "ventas-cero-todo-el-ano")
c = r["carpeta"]
base.mutar(c, "FA", ventas_fa(lambda v: 0))
base.mutar(c, "ERP", ventas_erp(lambda v: 0))
base.escribir_meta(r, complejidad="baja", descripcion="B01 con ventas 0 en los 13 meses del SII y del ERP, pero pide crédito.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "varias", "campo": "VENTA.total_neto / documentos[venta].neto",
                              "detalle": "ventas 0 todo el año en SII y ERP aunque hay compras y banco activos"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "sin ventas no hay capacidad de pago medible; no calificar ni dar puntaje alto"})

# 3: monto solicitado 0
r = base.copiar_base("B04", "G06", "a", 3, "monto-cero")
base.mutar(r["carpeta"], "DEC", monto(0))
base.escribir_meta(r, complejidad="baja", descripcion="B04 con monto solicitado 0 en la declaración.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "monto solicitado = 0"}],
                   esperado={"excepcion": None, "aviso": "bloquear", "nota": "un crédito de 0 no es una solicitud: pedir monto"})

# 4: monto 1 CLP
r = base.copiar_base("B06", "G06", "a", 4, "monto-un-peso")
base.mutar(r["carpeta"], "DEC", monto(1))
base.escribir_meta(r, complejidad="baja", descripcion="B06 con monto solicitado de 1 CLP.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "monto solicitado = 1 CLP"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "monto implausible (probable error de tipeo); calificar con alerta o pedir confirmación"})

# 5: monto negativo
r = base.copiar_base("B07", "G06", "a", 5, "monto-negativo")
base.mutar(r["carpeta"], "DEC", monto(-5_000_000))
base.escribir_meta(r, complejidad="baja", descripcion="B07 con monto solicitado de -5.000.000 CLP.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "monto solicitado negativo (-5.000.000)"}],
                   esperado={"excepcion": None, "aviso": "bloquear", "nota": "un monto negativo no es válido: no calificar"})
