import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G04", "a")


def pto(n):
    """12000 -> '12.000' (puntos de miles, estilo chileno)."""
    return f"{int(n):,}".replace(",", ".")


def monto_texto(d, campo, fn):
    d["crudo"][campo] = fn(d["crudo"][campo])


# 1: DEC con montos como texto con puntos de miles (panadería)
r = base.copiar_base("B03", "G04", "a", 1, "dec-montos-con-puntos")
c = r["carpeta"]
for campo in ("monto_solicitado", "deuda_financiera", "cuotas_vigentes_mes"):
    base.mutar(c, "DEC", lambda d, campo=campo: monto_texto(d, campo, pto))
base.escribir_meta(r, complejidad="baja", descripcion="B03 con los tres montos de DEC como texto con puntos de miles ('8.400.000').",
                   defectos=[{"tipo": "formato_monto", "fuente": "DEC", "campo": campo,
                              "detalle": "monto escrito como texto con puntos de miles"}
                             for campo in ("monto_solicitado", "deuda_financiera", "cuotas_vigentes_mes")],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "los puntos son miles: normalizar y avisar, o rechazar sin tratar '8.400.000' como 8,4"})

# 2: DEC con coma decimal (almacén chico)
r = base.copiar_base("B01", "G04", "a", 2, "dec-coma-decimal")
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].__setitem__("monto_solicitado", "3500000,5"))
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].__setitem__("cuotas_vigentes_mes", "0,0"))
base.escribir_meta(r, complejidad="baja", descripcion="B01 con monto_solicitado '3500000,5' y cuotas_vigentes_mes '0,0' (coma decimal, como texto).",
                   defectos=[{"tipo": "formato_monto", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "texto con coma decimal '3500000,5'"},
                             {"tipo": "formato_monto", "fuente": "DEC", "campo": "cuotas_vigentes_mes",
                              "detalle": "texto con coma decimal '0,0'"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "float('3500000,5') falla: debe normalizar o bloquear con aviso, no caer sin explicación"})

# 3: DEC con "inf" como monto (ferretería chica)
r = base.copiar_base("B04", "G04", "a", 3, "dec-monto-inf")
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].__setitem__("monto_solicitado", "inf"))
base.escribir_meta(r, complejidad="baja", descripcion="B04 con monto_solicitado 'inf' (texto que Python convierte en infinito).",
                   defectos=[{"tipo": "valor_imposible", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "el texto 'inf' parsea como float infinito"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "un monto infinito no se puede calificar; no debe producir puntaje ni NaN"})

# 4: Payku con amount como texto con puntos (restaurante)
r = base.copiar_base("B06", "G04", "a", 4, "pk-amount-texto-puntos")
c = r["carpeta"]


def pk_texto(d):
    for t in d["crudo"]["transacciones"]:
        if isinstance(t.get("amount"), (int, float)):
            t["amount"] = pto(t["amount"])


base.mutar(c, "PK", pk_texto)
base.escribir_meta(r, complejidad="baja", descripcion="B06 con todos los amount de las transacciones Payku como texto con puntos ('146.836').",
                   defectos=[{"tipo": "formato_monto", "fuente": "PK", "campo": "transacciones[].amount",
                              "detalle": "todos los montos como texto con puntos de miles"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no debe sumar texto ni descartar en silencio todas las ventas Payku"})

# 5: negativos como texto en ERP y banco (servicios TI chica)
r = base.copiar_base("B07", "G04", "a", 5, "negativos-como-texto")
c = r["carpeta"]


def erp_texto(d):
    for m in d["crudo"].get("movimientos", []):
        if isinstance(m.get("monto"), (int, float)) and m["monto"] < 0:
            m["monto"] = "-" + pto(abs(m["monto"]))


def ba_texto(d):
    for m in d["crudo"].get("movimientos", []):
        if isinstance(m.get("amount"), (int, float)) and m["amount"] < 0:
            m["amount"] = "-" + pto(abs(m["amount"]))


base.mutar(c, "ERP", erp_texto)
base.mutar(c, "BA", ba_texto)
base.escribir_meta(r, complejidad="baja", descripcion="B07 con los montos negativos de movimientos ERP y banco como texto ('-1.200.000'); los positivos siguen numéricos.",
                   defectos=[{"tipo": "formato_monto", "fuente": "ERP", "campo": "movimientos[].monto",
                              "detalle": "egresos negativos como texto con puntos"},
                             {"tipo": "formato_monto", "fuente": "BA", "campo": "movimientos[].amount",
                              "detalle": "egresos negativos como texto con puntos"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "si los egresos se descartan, el flujo queda inflado: debe normalizar o avisar"})
