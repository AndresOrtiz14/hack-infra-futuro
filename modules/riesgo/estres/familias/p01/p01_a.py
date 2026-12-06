import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P01", "a")

# 1 heladería, cuota moderada, caja normal
r = base.nuevo_set("P01", "a", 1, "heladeria-sur", semilla=1101, rubro="restaurante", estacional="heladeria",
                   ventas=8_000_000, cuota_rel=0.06, monto_rel=1.3, saldo_rel=0.8)
base.escribir_meta(r, complejidad="baja", descripcion="Heladería con ventas 4x mayores en verano que en invierno y cuota moderada.",
                   fenomenos=["estacionalidad fuerte"], senales_esperadas=[], gemelo=None)

# 2 juguetería, pico de diciembre
r = base.nuevo_set("P01", "a", 2, "jugueteria-navidad", semilla=1102, rubro="comercio", estacional="jugueteria",
                   ventas=10_000_000, cuota_rel=0.05, monto_rel=1.2, saldo_rel=1.0)
base.escribir_meta(r, complejidad="baja", descripcion="Juguetería: diciembre vende 5x un mes normal; el resto del año es plano y bajo.",
                   fenomenos=["estacionalidad fuerte", "pico navideño"], senales_esperadas=[], gemelo=None)

# 3 y 4 uniformes, gemelos de caja
for n, slug, saldo in ((3, "uniformes-caja-holgada", 1.8), (4, "uniformes-caja-justa", 0.15)):
    r = base.nuevo_set("P01", "a", n, slug, semilla=1103, rubro="comercio", estacional="uniformes",
                       ventas=9_000_000, cuota_rel=0.09, monto_rel=1.2, saldo_rel=saldo)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Uniformes escolares: ventas concentradas en feb-mar, caja {'holgada' if n == 3 else 'justa'}.",
                       fenomenos=["estacionalidad fuerte", "caja holgada" if n == 3 else "caja justa en temporada baja"],
                       senales_esperadas=[],
                       gemelo=None if n == 3 else {"de": "P01-a3", "factor": "caja inicial", "mas_riesgoso": "P01-a4"})

# 5 turismo con cuota moderada
r = base.nuevo_set("P01", "a", 5, "turismo-cosecha", semilla=1105, rubro="restaurante", estacional="turismo",
                   ventas=7_000_000, cuota_rel=0.07, monto_rel=1.2, saldo_rel=0.7)
base.escribir_meta(r, complejidad="baja", descripcion="Servicio turístico con temporada alta de verano y cuota moderada.",
                   fenomenos=["estacionalidad fuerte"], senales_esperadas=[], gemelo=None)
