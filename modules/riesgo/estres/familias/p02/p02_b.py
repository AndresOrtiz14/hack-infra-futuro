import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P02", "b")

# 1 crecimiento fuerte en el pasado, el futuro se da vuelta
r = base.nuevo_set("P02", "b", 1, "crecimiento-que-se-revierte", semilla=1201, rubro="comercio", tendencia=0.5,
                   ventas=9_000_000, cuota_rel=0.22, monto_rel=1.5, saldo_rel=0.3,
                   futuro={"tendencia": -0.35, "nivel_factor": 0.85})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Ventas crecen 50 % anual en el pasado, con cuota alta y caja baja; en los próximos 12 meses se revierten (-35 % anual).",
                   fenomenos=["crecimiento fuerte pasado", "futuro en caída"], senales_esperadas=[], gemelo=None)

# 2 caída lenta en el pasado, el futuro rebota
r = base.nuevo_set("P02", "b", 2, "caida-lenta-que-rebota", semilla=1202, rubro="servicios_ti", tendencia=-0.12,
                   ventas=10_000_000, cuota_rel=0.08, monto_rel=1.2, saldo_rel=1.2,
                   futuro={"tendencia": 0.25})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Ventas caen lento (-12 % anual) con cuota baja y caja sana; el futuro rebota (+25 %).",
                   fenomenos=["caída lenta pasada", "futuro en recuperación"], senales_esperadas=["ventas_en_caida"], gemelo=None)

# 3 y 4 meseta, gemelos: futuro plano vs recesión
for n, slug, fut in ((3, "meseta-futuro-plano", None),
                     (4, "meseta-con-recesion", {"recesion": {"inicio": 2, "meses": 6, "caida": 0.4}})):
    r = base.nuevo_set("P02", "b", n, slug, semilla=1203, rubro="comercio", tendencia=0.0,
                       ventas=8_000_000, cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.15, futuro=fut)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Meseta de ventas en el pasado con cuota 10 % y caja casi nula; el futuro {'sigue plano' if n == 3 else 'trae una recesión de 6 meses (-40 %)'}.",
                       fenomenos=["meseta pasada", "futuro plano" if n == 3 else "recesión futura"],
                       senales_esperadas=[],
                       gemelo=None if n == 3 else {"de": "P02-b3", "factor": "futuro (recesión)", "mas_riesgoso": "P02-b4"})

# 5 solo inflación pasada, futuro con tendencia negativa moderada
r = base.nuevo_set("P02", "b", 5, "inflacion-que-se-agota", semilla=1205, rubro="almacen", tendencia=0.04,
                   ventas=7_000_000, cuota_rel=0.07, monto_rel=1.2, saldo_rel=0.9,
                   futuro={"tendencia": -0.10})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Ventas suben solo lo que la inflación (4 %) con cuota 7 % y caja normal; el futuro cae levemente (-10 %).",
                   fenomenos=["solo inflación pasada", "futuro en leve caída"], senales_esperadas=[], gemelo=None)
