import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P01", "e")

REC = {"recesion": {"inicio": 2, "meses": 4, "caida": 0.3}}

# 1 heladería: recesión futura en pleno invierno, poca caja
r = base.nuevo_set("P01", "e", 1, "heladeria-recesion-poca-caja", semilla=1501, rubro="restaurante", estacional="heladeria",
                   ventas=9_000_000, gastos_fijos=1_600_000, cuota_rel=0.09, deuda_rel=2.0, monto_rel=1.3, saldo_rel=0.25,
                   futuro=REC)
base.escribir_meta(r, complejidad="alta", descripcion="Heladería con pico de verano, fijos altos, cuota pesada y caja mínima; una recesión de 4 meses cae sobre el invierno.",
                   fenomenos=["estacionalidad fuerte", "recesión futura", "poca caja", "gastos fijos altos"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)

# 2 y 3 juguetería, gemelos de caja con recesión futura
for n, slug, saldo in ((2, "jugueteria-recesion-caja-holgada", 1.6), (3, "jugueteria-recesion-caja-justa", 0.2)):
    r = base.nuevo_set("P01", "e", n, slug, semilla=1502, rubro="comercio", estacional="jugueteria",
                       ventas=11_000_000, gastos_fijos=1_400_000, cuota_rel=0.08, deuda_rel=1.8, monto_rel=1.1, saldo_rel=saldo,
                       futuro=REC)
    base.escribir_meta(r, complejidad="alta",
                       descripcion=f"Juguetería con pico de diciembre y recesión futura; caja {'holgada' if n == 2 else 'justa'} (mismos datos, otro saldo).",
                       fenomenos=["estacionalidad fuerte", "recesión futura", "caja " + ("holgada" if n == 2 else "justa")],
                       senales_esperadas=[] if n == 2 else ["no_cubre_cuota"],
                       gemelo=None if n == 2 else {"de": "P01-e2", "factor": "caja inicial", "mas_riesgoso": "P01-e3"})

# 4 y 5 turismo, gemelos de caja con recesión y pérdida de cliente
FUT4 = {"recesion": {"inicio": 3, "meses": 5, "caida": 0.35}, "pierde_cliente": {"mes": 4, "fraccion": 0.5}}
for n, slug, saldo in ((4, "turismo-recesion-caja-alta", 1.4), (5, "turismo-recesion-caja-baja", 0.15)):
    r = base.nuevo_set("P01", "e", n, slug, semilla=1504, rubro="servicios_ti", estacional="turismo",
                       ventas=10_000_000, gastos_fijos=2_000_000, cuota_rel=0.10, deuda_rel=2.2, monto_rel=1.2, saldo_rel=saldo,
                       share_factura=0.6, futuro=FUT4)
    base.escribir_meta(r, complejidad="alta",
                       descripcion=f"Turismo con temporada alta marcada, fijos altos, recesión y pérdida de la mitad del cliente principal; caja {'alta' if n == 4 else 'baja'}.",
                       fenomenos=["estacionalidad fuerte", "recesión futura", "pérdida de cliente", "caja " + ("alta" if n == 4 else "baja")],
                       senales_esperadas=[] if n == 4 else ["no_cubre_cuota"],
                       gemelo=None if n == 4 else {"de": "P01-e4", "factor": "caja inicial", "mas_riesgoso": "P01-e5"})
