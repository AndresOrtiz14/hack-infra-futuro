import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P07", "a")

# Misma economía relativa (ventas 9 M, cuota 0,08, monto 1,0, caja 0,8 mes) en 5 rubros distintos.
COMUN = dict(ventas=9_000_000, cuota_rel=0.08, monto_rel=1.0, saldo_rel=0.8)

# 1 comercio sano
r = base.nuevo_set("P07", "a", 1, "comercio-economia-comun", semilla=7101, rubro="comercio", **COMUN,
                   futuro={"tendencia": 0.02})
base.escribir_meta(r, complejidad="baja",
    descripcion="Comercio de 9 M mensuales con cuota baja, monto de un mes de ventas y caja de 0,8 meses; economía relativa común del lote.",
    fenomenos=["rubro comercio", "economía relativa común"], senales_esperadas=[], gemelo=None)

# 2 almacén, misma economía
r = base.nuevo_set("P07", "a", 2, "almacen-economia-comun", semilla=7101, rubro="almacen", **COMUN,
                   futuro={"tendencia": 0.02})
base.escribir_meta(r, complejidad="baja",
    descripcion="Almacén de barrio con las mismas fracciones del lote (cuota 8 %, monto 1 mes, caja 0,8 mes); márgenes propios del rubro.",
    fenomenos=["rubro almacén", "economía relativa común"], senales_esperadas=[],
    gemelo={"de": "P07-a1", "factor": "rubro (comercio vs almacén)", "mas_riesgoso": "igual"})

# 3 panadería, misma economía pero con caída real futura
r = base.nuevo_set("P07", "a", 3, "panaderia-economia-comun-futuro-flojo", semilla=7103, rubro="panaderia", **COMUN,
                   futuro={"tendencia": -0.15, "volatilidad": 1.3})
base.escribir_meta(r, complejidad="baja",
    descripcion="Panadería con las fracciones del lote, pero cuyo futuro real es de ventas a la baja y más volátiles; el pasado no lo muestra.",
    fenomenos=["rubro panadería", "caída futura no visible"], senales_esperadas=[], gemelo=None)

# 4 restaurante, misma economía pero cuota alta y caja corta (riesgoso)
r = base.nuevo_set("P07", "a", 4, "restaurante-cuota-alta-caja-corta", semilla=7104, rubro="restaurante",
                   ventas=9_000_000, cuota_rel=0.16, monto_rel=1.4, saldo_rel=0.15,
                   futuro={"tendencia": -0.10})
base.escribir_meta(r, complejidad="baja",
    descripcion="Restaurante con cuota alta (16 % de ventas), monto de 1,4 meses y caja casi nula; márgenes de rubro estrechos.",
    fenomenos=["rubro restaurante", "cuota alta", "caja corta"], senales_esperadas=[], gemelo=None)

# 5 ferretería, misma economía común
r = base.nuevo_set("P07", "a", 5, "ferreteria-economia-comun", semilla=7105, rubro="ferreteria", **COMUN,
                   futuro={"tendencia": 0.0})
base.escribir_meta(r, complejidad="baja",
    descripcion="Ferretería con las fracciones comunes del lote; inventario y compras propios del rubro, futuro plano.",
    fenomenos=["rubro ferretería", "economía relativa común"], senales_esperadas=[], gemelo=None)
