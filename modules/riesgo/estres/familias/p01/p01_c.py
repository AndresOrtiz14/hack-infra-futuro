import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P01", "c")

# 1 heladería con tendencia fuerte de crecimiento
r = base.nuevo_set("P01", "c", 1, "heladeria-creciente", semilla=1301, rubro="restaurante", estacional="heladeria",
                   tendencia=0.25, ventas=8_000_000, cuota_rel=0.08, monto_rel=1.3, saldo_rel=0.8)
base.escribir_meta(r, complejidad="media", descripcion="Heladería con estacionalidad fuerte y crecimiento anual de 25 %; cuota moderada.",
                   fenomenos=["estacionalidad fuerte", "tendencia al alza"], senales_esperadas=[], gemelo=None)

# 2 y 3 juguetería gemelos de caja: holgada vs justa
for n, slug, saldo in ((2, "jugueteria-caja-holgada", 2.0), (3, "jugueteria-caja-justa", 0.1)):
    r = base.nuevo_set("P01", "c", n, slug, semilla=1302, rubro="comercio", estacional="jugueteria",
                       tendencia=0.05, ventas=10_000_000, cuota_rel=0.15, monto_rel=1.5, saldo_rel=saldo,
                       gastos_fijos=1_500_000)
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Juguetería con pico de diciembre, cuota y gastos fijos; caja {'holgada' if n == 2 else 'justa'} al inicio.",
                       fenomenos=["estacionalidad fuerte", "caja holgada" if n == 2 else "caja justa en temporada baja"],
                       senales_esperadas=[] if n == 2 else ["no_cubre_cuota"],
                       gemelo=None if n == 2 else {"de": "P01-c2", "factor": "caja inicial", "mas_riesgoso": "P01-c3"})

# 4 cosecha con tendencia a la baja y deuda oculta
r = base.nuevo_set("P01", "c", 4, "cosecha-en-baja", semilla=1304, rubro="almacen", estacional="cosecha",
                   tendencia=-0.12, ventas=9_000_000, cuota_rel=0.14, declara_cuota=0.5, monto_rel=1.6, saldo_rel=0.3,
                   gastos_fijos=1_200_000, futuro={"tendencia": -0.15})
base.escribir_meta(r, complejidad="media",
                   descripcion="Agrícola de cosecha con ventas concentradas, tendencia a la baja, cuota declarada a medias y poca caja.",
                   fenomenos=["estacionalidad fuerte", "tendencia a la baja", "cuota subdeclarada"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)

# 5 turismo con crecimiento, deuda alta y destino inversión
r = base.nuevo_set("P01", "c", 5, "turismo-inversion", semilla=1305, rubro="restaurante", estacional="turismo",
                   tendencia=0.15, ventas=7_000_000, cuota_rel=0.12, monto_rel=2.0, saldo_rel=0.5,
                   gastos_fijos=900_000)
base.escribir_meta(r, complejidad="media",
                   descripcion="Servicio turístico en crecimiento con temporada de verano, deuda vigente y monto alto.",
                   fenomenos=["estacionalidad fuerte", "tendencia al alza", "monto alto"], senales_esperadas=[], gemelo=None)
