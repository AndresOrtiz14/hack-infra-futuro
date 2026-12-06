import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G05", "b")


def sobre_tx(r, fn):
    """Aplica fn(indice, transaccion) a cada transaccion Payku."""
    def f(d):
        for i, t in enumerate(d["crudo"]["transacciones"]):
            fn(i, t)
    base.mutar(r["carpeta"], "PK", f)


def rechazar(i, t):
    t["status"] = "rejected"
    t["nullify"] = None
    t["gateway_response"] = {"status": "rejected"}


def anular(i, t):
    t["status"] = "success"
    t["nullify"] = {"status": "complete"}


# 1: todo rechazado (restaurante)
r = base.copiar_base("B06", "G05", "b", 1, "pk-todo-rechazado")
sobre_tx(r, rechazar)
base.escribir_meta(r, complejidad="baja", descripcion="B06 con todas las transacciones Payku en status rejected (las conciliaciones y el resto siguen igual).",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "PK", "campo": "transacciones[].status",
                              "detalle": "100 % de las transacciones rejected: Payku no cobró nada, pero el ERP y el banco muestran depósitos"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ventas Payku verificadas = 0 con depósitos Payku en el banco: no confiar en el canal, avisar"})

# 2: todo anulado (panadería)
r = base.copiar_base("B03", "G05", "b", 2, "pk-todo-anulado")
sobre_tx(r, anular)
base.escribir_meta(r, complejidad="baja", descripcion="B03 con todas las transacciones Payku anuladas (nullify complete).",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "PK", "campo": "transacciones[].nullify",
                              "detalle": "100 % de las transacciones tiene nullify complete: todo anulado"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ventas Payku netas de anulaciones = 0: avisar, no extrapolar ventas desde Payku"})

# 3: estados desconocidos en 30 % (almacén chico)
r = base.copiar_base("B01", "G05", "b", 3, "pk-estados-pendiente-y-signos")
raros = ["pendiente", "??", "PENDING", ""]
sobre_tx(r, lambda i, t: t.__setitem__("status", raros[i % 4]) if i % 10 < 3 else None)
base.escribir_meta(r, complejidad="baja", descripcion="B01 con 3 de cada 10 transacciones Payku con status 'pendiente', '??', 'PENDING' o vacío.",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "PK", "campo": "transacciones[].status",
                              "detalle": "30 % de estados fuera del catálogo (success/rejected)"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no contar lo desconocido como venta cobrada ni descartarlo en silencio: avisar cuántas filas"})

# 4: montos 0 en todas las transacciones (servicios TI chica)
r = base.copiar_base("B07", "G05", "b", 4, "pk-montos-cero")
sobre_tx(r, lambda i, t: t.__setitem__("amount", 0))
base.escribir_meta(r, complejidad="baja", descripcion="B07 con amount 0 en todas las transacciones Payku (status success).",
                   defectos=[{"tipo": "monto_cero_o_negativo", "fuente": "PK", "campo": "transacciones[].amount",
                              "detalle": "100 % de las transacciones success con monto 0"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "Payku suma 0 aunque hay transacciones: avisar que el canal está vacío o corrupto"})

# 5: mezcla de basura (ferretería chica): mitad rechazada, un cuarto '??', un cuarto monto 0
r = base.copiar_base("B04", "G05", "b", 5, "pk-mezcla-rechazo-desconocido-cero")


def mezcla(i, t):
    k = i % 4
    if k < 2:
        rechazar(i, t)
    elif k == 2:
        t["status"] = "??"
    else:
        t["amount"] = 0


sobre_tx(r, mezcla)
base.escribir_meta(r, complejidad="baja", descripcion="B04 con la mitad de las transacciones Payku rechazadas, un cuarto con status '??' y un cuarto con monto 0.",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "PK", "campo": "transacciones[].status",
                              "detalle": "25 % con status '??'"},
                             {"tipo": "monto_cero_o_negativo", "fuente": "PK", "campo": "transacciones[].amount",
                              "detalle": "25 % con monto 0"},
                             {"tipo": "estado_desconocido", "fuente": "PK", "campo": "transacciones[].status",
                              "detalle": "50 % rejected"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "Payku casi sin ventas válidas: avisar y no usarlo para estimar ventas"})
