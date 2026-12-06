import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P07", "c")

# Glosas reales y variadas del ERP (conceptos). Mismos números, distinta redacción.
GLOSAS = {"compras": "compra a credito", "remuneraciones": "pago imposiciones",
          "cuota": "leasing camioneta", "arriendo": "pago arriendo local",
          "servicios": "luz agua internet", "impuestos": "F29 iva mensual"}

# 1 base: glosas por defecto
r = base.nuevo_set("P07", "c", 1, "comercio-glosas-estandar", semilla=7301, rubro="comercio",
                   ventas=12_000_000, cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.6,
                   futuro={"tendencia": 0.0})
base.escribir_meta(r, complejidad="media",
    descripcion="Comercio de 12 M con cuota 10 %, monto 1,2 meses y caja 0,6 mes; glosas estándar del ERP (referencia del par).",
    fenomenos=["glosas estándar", "referencia"], senales_esperadas=[], gemelo=None)

# 2 gemelo: mismas cifras, glosas coloquiales y variadas
r = base.nuevo_set("P07", "c", 2, "comercio-glosas-coloquiales", semilla=7301, rubro="comercio",
                   ventas=12_000_000, cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.6,
                   futuro={"tendencia": 0.0}, conceptos=GLOSAS)
base.escribir_meta(r, complejidad="media",
    descripcion="Igual al set 1 (misma semilla y economía) pero el ERP anota 'compra a credito', 'pago imposiciones', 'leasing camioneta', etc.",
    fenomenos=["glosas variadas", "leasing como cuota", "mismas cifras"],
    senales_esperadas=[],
    gemelo={"de": "P07-c1", "factor": "redacción de las glosas", "mas_riesgoso": "igual"})

# 3 restaurante con glosas de remuneraciones y fijos distintas, caja ajustada
r = base.nuevo_set("P07", "c", 3, "restaurante-glosas-sueldos-anticipos", semilla=7303, rubro="restaurante",
                   ventas=20_000_000, cuota_rel=0.12, monto_rel=1.0, saldo_rel=0.5,
                   gastos_fijos=1_500_000, futuro={"tendencia": 0.0},
                   conceptos={"remuneraciones": "anticipo sueldos", "fijos": "pago gas y mantencion",
                              "arriendo": "arriendo local mesa", "cuota": "cuota credito maquinaria"})
base.escribir_meta(r, complejidad="media",
    descripcion="Restaurante de 20 M con glosas distintas (anticipo sueldos, cuota crédito maquinaria) y cuota 12 %; economía sana.",
    fenomenos=["glosas variadas", "rubro restaurante"], senales_esperadas=[], gemelo=None)

# 4 ferretería con glosas de leasing, deuda moderada
r = base.nuevo_set("P07", "c", 4, "ferreteria-glosas-leasing", semilla=7304, rubro="ferreteria",
                   ventas=15_000_000, cuota_rel=0.10, monto_rel=1.1, saldo_rel=0.6,
                   futuro={"tendencia": 0.0},
                   conceptos={"cuota": "pago leasing", "compras": "compra a credito",
                              "remuneraciones": "pago imposiciones"})
base.escribir_meta(r, complejidad="media",
    descripcion="Ferretería de 15 M con glosas de leasing y compras a crédito; cuota 10 %, caja 0,6 mes (referencia del par con el set 5).",
    fenomenos=["glosas variadas", "leasing"], senales_esperadas=[], gemelo=None)

# 5 gemelo de 4: mismas glosas, deuda pesada y caja corta
r = base.nuevo_set("P07", "c", 5, "ferreteria-glosas-leasing-cuota-pesada", semilla=7304, rubro="ferreteria",
                   ventas=15_000_000, cuota_rel=0.22, monto_rel=1.1, saldo_rel=0.12,
                   futuro={"tendencia": -0.12},
                   conceptos={"cuota": "pago leasing", "compras": "compra a credito",
                              "remuneraciones": "pago imposiciones"})
base.escribir_meta(r, complejidad="media",
    descripcion="Igual al set 4 en glosas y semilla, con cuota 22 % de ventas, caja casi nula y futuro a la baja: economía real riesgosa.",
    fenomenos=["glosas variadas", "cuota pesada", "caja corta", "futuro a la baja"],
    senales_esperadas=["no_cubre_cuota"],
    gemelo={"de": "P07-c4", "factor": "deuda, caja y futuro", "mas_riesgoso": "P07-c5"})
