import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G09", "a")

INFO = {"nota": "volumen extremo pero legítimo: se califica y se avisa del volumen o de la rareza"}


def volumen(r, n_desc, detalle, aviso="informar", extra=None):
    base.escribir_meta(r, complejidad="baja", descripcion=n_desc,
                       defectos=[{"tipo": "volumen", "fuente": "PK", "campo": "transacciones", "detalle": detalle}],
                       esperado={"excepcion": None, "aviso": aviso, **INFO})


# 1: 5.000 transacciones Payku (panadería)
r = base.nuevo_set("G09", "a", 1, "pk-5000-tx", rubro="panaderia", ventas=7_000_000, pk_share=0.6,
                   n_transacciones=5_000, semilla=9011)
volumen(r, "Panadería con 5.000 transacciones Payku en la ventana (unas 385 al mes).",
        "n_transacciones=5000 en Payku")

# 2: 10.000 transacciones Payku (restaurante)
r = base.nuevo_set("G09", "a", 2, "pk-10000-tx", rubro="restaurante", ventas=12_000_000, pk_share=0.7,
                   n_transacciones=10_000, semilla=9012)
volumen(r, "Restaurante con 10.000 transacciones Payku (unas 770 al mes).", "n_transacciones=10000 en Payku")

# 3: 20.000 transacciones Payku (almacén grande)
r = base.nuevo_set("G09", "a", 3, "pk-20000-tx", rubro="almacen", ventas=60_000_000, pk_share=0.8,
                   n_transacciones=20_000, semilla=9013)
volumen(r, "Almacén grande con 20.000 transacciones Payku (tope de la perilla).", "n_transacciones=20000 en Payku")

# 4: una transacción al mes (ticket enorme por transacción)
r = base.nuevo_set("G09", "a", 4, "una-tx-al-mes", rubro="servicios_ti", ventas=5_000_000, pk_share=0.5,
                   n_transacciones=13, semilla=9014)
volumen(r, "Servicios TI con solo 13 transacciones Payku en 13 meses (una al mes, cada una de millones).",
        "n_transacciones=13: una transacción Payku por mes, con montos unitarios enormes", aviso="advertir")

# 5: ventas 4.000 millones al mes
r = base.nuevo_set("G09", "a", 5, "ventas-4000-millones", rubro="ferreteria", ventas=4_000_000_000, monto_rel=0.5,
                   n_transacciones=20_000, semilla=9015)
volumen(r, "Ferretería con ventas de 4.000 millones de CLP al mes (montos del orden de 1e10) y 20.000 transacciones.",
        "ventas=4.000 M/mes: escala mil veces mayor que una pyme típica; montos y documentos extremos")
