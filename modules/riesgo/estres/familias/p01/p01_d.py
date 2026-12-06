import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P01", "d")
# "destino" choca con el parámetro posicional de generar_pyme: se fija por defecto (los 5 sets son de inversión)
base.DEFECTO["destino"] = "inversion"

# 1 uniformes con deuda vigente moderada e inversión (sano)
r = base.nuevo_set("P01", "d", 1, "uniformes-inversion", semilla=1401, rubro="comercio", estacional="uniformes",
                   tendencia=0.08, ventas=11_000_000, cuota_rel=0.07, monto_rel=1.4,
                   saldo_rel=1.5, gastos_fijos=1_000_000)
base.escribir_meta(r, complejidad="media",
                   descripcion="Uniformes con pico feb-mar, deuda vigente baja, caja holgada y crédito para inversión.",
                   fenomenos=["estacionalidad fuerte", "deuda vigente", "destino inversión", "caja holgada"],
                   senales_esperadas=[], gemelo=None)

# 2 y 3 gemelos: heladería con cuota vigente declarada completa vs a medias (deuda oculta)
for n, slug, dec in ((2, "heladeria-cuota-declarada", 1.0), (3, "heladeria-cuota-oculta", 0.4)):
    r = base.nuevo_set("P01", "d", n, slug, semilla=1402, rubro="restaurante", estacional="heladeria",
                       tendencia=0.05, ventas=9_000_000, cuota_rel=0.09, declara_cuota=dec, monto_rel=1.5,
                       saldo_rel=0.4, gastos_fijos=1_000_000)
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Heladería con deuda vigente fuerte, inversión y poca caja; cuota {'declarada completa' if n == 2 else 'declarada al 40 %'} en la solicitud.",
                       fenomenos=["estacionalidad fuerte", "deuda vigente", "destino inversión"] + ([] if n == 2 else ["cuota subdeclarada"]),
                       senales_esperadas=["no_cubre_cuota"] if n == 2 else ["no_cubre_cuota", "T1"],
                       gemelo=None if n == 2 else {"de": "P01-d2", "factor": "deuda oculta", "mas_riesgoso": "igual"})

# 4 turismo con garantía, deuda vigente y destino inversión
r = base.nuevo_set("P01", "d", 4, "turismo-garantia", semilla=1404, rubro="servicios_ti", estacional="turismo",
                   tendencia=0.10, ventas=8_000_000, cuota_rel=0.10, monto_rel=2.2,
                   saldo_rel=0.7, gastos_fijos=1_100_000, garantia={"valor": 40_000_000, "tipo": "hipoteca"})
base.escribir_meta(r, complejidad="media",
                   descripcion="Turismo con temporada de verano, deuda vigente, monto alto para inversión y garantía hipotecaria.",
                   fenomenos=["estacionalidad fuerte", "deuda vigente", "destino inversión", "monto alto", "garantía"],
                   senales_esperadas=[], gemelo=None)

# 5 alta: estacionalidad extrema, DSCR medio cercano a 1
r = base.nuevo_set("P01", "d", 5, "jugueteria-extrema-dscr1", semilla=1405, rubro="comercio",
                   estacional=[0.35, 0.35, 0.4, 0.5, 0.5, 0.6, 0.7, 0.7, 0.8, 1.2, 2.3, 4.6],
                   tendencia=0.0, ventas=10_000_000, cuota_rel=0.08, monto_rel=1.3,
                   saldo_rel=0.25, gastos_fijos=900_000, ruido=0.12, futuro={"volatilidad": 1.3})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Juguetería con ventas 13x entre febrero y diciembre; promedio anual da DSCR cercano a 1 pero la caja de temporada baja no alcanza para cuota y fijos.",
                   fenomenos=["estacionalidad extrema", "DSCR medio ~1", "caja justa", "deuda vigente", "destino inversión"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)
