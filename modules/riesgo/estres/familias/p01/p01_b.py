import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P01", "b")

# 1 heladería con gastos fijos altos
r = base.nuevo_set("P01", "b", 1, "heladeria-fijos-altos", semilla=1201, rubro="restaurante", estacional="heladeria",
                   ventas=8_000_000, gastos_fijos=1_800_000, cuota_rel=0.07, monto_rel=1.2, saldo_rel=0.8)
base.escribir_meta(r, complejidad="baja", descripcion="Heladería: ventas 4x en verano y gastos fijos altos que no bajan en invierno; la cuota pesa en temporada baja.",
                   fenomenos=["estacionalidad fuerte", "gastos fijos altos", "cuota pesada en temporada baja"],
                   senales_esperadas=[], gemelo=None)

# 2 juguetería con gastos fijos altos
r = base.nuevo_set("P01", "b", 2, "jugueteria-arriendo-alto", semilla=1202, rubro="comercio", estacional="jugueteria",
                   ventas=10_000_000, gastos_fijos=1_500_000, cuota_rel=0.06, monto_rel=1.2, saldo_rel=0.9)
base.escribir_meta(r, complejidad="baja", descripcion="Juguetería: pico de diciembre y arriendo/sueldos fijos altos todo el año.",
                   fenomenos=["estacionalidad fuerte", "pico navideño", "gastos fijos altos"],
                   senales_esperadas=[], gemelo=None)

# 3 y 4 uniformes, gemelos de gastos fijos
for n, slug, fijos in ((3, "uniformes-fijos-bajos", 600_000), (4, "uniformes-fijos-altos", 2_400_000)):
    r = base.nuevo_set("P01", "b", n, slug, semilla=1203, rubro="comercio", estacional="uniformes",
                       ventas=9_000_000, gastos_fijos=fijos, cuota_rel=0.08, monto_rel=1.2, saldo_rel=0.5)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Uniformes escolares concentrados en feb-mar con gastos fijos {'bajos' if n == 3 else 'altos'}.",
                       fenomenos=["estacionalidad fuerte", "gastos fijos " + ("bajos" if n == 3 else "altos")],
                       senales_esperadas=[],
                       gemelo=None if n == 3 else {"de": "P01-b3", "factor": "gastos fijos", "mas_riesgoso": "P01-b4"})

# 5 cosecha con cuota alta y fijos moderados
r = base.nuevo_set("P01", "b", 5, "cosecha-cuota-alta", semilla=1205, rubro="almacen", estacional="cosecha",
                   ventas=7_000_000, gastos_fijos=1_200_000, cuota_rel=0.14, monto_rel=1.0, saldo_rel=0.4)
base.escribir_meta(r, complejidad="baja", descripcion="Productor con cosecha concentrada, cuota alta y gastos fijos que corren todo el año: la cuota cae en meses sin ingreso.",
                   fenomenos=["estacionalidad fuerte", "gastos fijos altos", "cuota alta en temporada baja"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)
