import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P02", "a")

# 1 crecimiento fuerte, caja sana
r = base.nuevo_set("P02", "a", 1, "crecimiento-fuerte", semilla=2101, rubro="servicios_ti", tendencia=0.45,
                   ventas=9_000_000, cuota_rel=0.06, monto_rel=1.2, saldo_rel=1.0,
                   futuro={"tendencia": 0.3})
base.escribir_meta(r, complejidad="baja", descripcion="Servicios TI con crecimiento sostenido de 45% anual y cuota moderada; el crecimiento continua.",
                   fenomenos=["crecimiento fuerte"], senales_esperadas=[], gemelo=None)

# 2 solo inflación
r = base.nuevo_set("P02", "a", 2, "solo-inflacion", semilla=2102, rubro="almacen", tendencia=0.04,
                   ventas=8_000_000, cuota_rel=0.07, monto_rel=1.1, saldo_rel=0.9)
base.escribir_meta(r, complejidad="baja", descripcion="Almacén cuyas ventas suben 4% anual, solo inflación; sin crecimiento real, cuota moderada.",
                   fenomenos=["crecimiento solo nominal"], senales_esperadas=[], gemelo=None)

# 3 y 4 gemelos: meseta vs caída lenta
for n, slug, tend, fut in ((3, "meseta", 0.0, 0.0), (4, "caida-lenta", -0.22, -0.22)):
    r = base.nuevo_set("P02", "a", n, slug, semilla=2103, rubro="comercio", tendencia=tend,
                       ventas=9_000_000, cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.5,
                       futuro={"tendencia": fut})
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Comercio con {'ventas planas (meseta)' if n == 3 else 'caída lenta de 22% anual en las ventas'}, cuota 10% de ventas y caja justa.",
                       fenomenos=["meseta" if n == 3 else "caída lenta"],
                       senales_esperadas=[] if n == 3 else ["ventas_en_caida"],
                       gemelo=None if n == 3 else {"de": "P02-a3", "factor": "tendencia de ventas", "mas_riesgoso": "P02-a4"})

# 5 recuperación
r = base.nuevo_set("P02", "a", 5, "recuperacion", semilla=2105, rubro="restaurante", tendencia=0.12,
                   ventas=7_000_000, cuota_rel=0.07, monto_rel=1.2, saldo_rel=0.8,
                   futuro={"tendencia": 0.1})
base.escribir_meta(r, complejidad="baja", descripcion="Restaurante que se recupera con crecimiento moderado de 12% anual y cuota baja.",
                   fenomenos=["recuperación"], senales_esperadas=[], gemelo=None)
