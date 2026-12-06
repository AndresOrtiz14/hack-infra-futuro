import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P02", "c")

# 1 y 2 gemelos: crecimiento que quema caja (saldo bajo) vs mismo crecimiento con colchon
for n, slug, saldo in ((1, "crecimiento-quema-caja", 0.12), (2, "crecimiento-con-colchon", 1.4)):
    r = base.nuevo_set("P02", "c", n, slug, semilla=2301, rubro="servicios_ti", tendencia=0.40,
                       ventas=10_000_000, gastos_fijos=3_000_000, cuota_rel=0.10, monto_rel=1.3,
                       saldo_rel=saldo, futuro={"tendencia": 0.0})
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Servicios TI que crece 40% anual con gastos fijos de 3 M/mes; {'caja casi vacía (0,12x ventas)' if n == 1 else 'colchón de caja de 1,4x ventas'}; el crecimiento se frena a futuro.",
                       fenomenos=["crecimiento que quema caja" if n == 1 else "crecimiento financiado con colchón"],
                       senales_esperadas=[],
                       gemelo=None if n == 1 else {"de": "P02-c1", "factor": "caja inicial", "mas_riesgoso": "P02-c1"})

# 3 y 4 gemelos: caida tapada por peak estacional vs peak sin caida de fondo
peak = [0.8, 0.8, 0.85, 0.9, 0.9, 0.95, 1.0, 1.0, 1.05, 1.1, 1.5, 1.6]
for n, slug, tend, fut, cai in ((3, "caida-tapada-por-peak", -0.30, -0.25, 0.9),
                                (4, "peak-sin-caida", 0.03, 0.0, 1.0)):
    r = base.nuevo_set("P02", "c", n, slug, semilla=2303, rubro="comercio", tendencia=tend,
                       estacional=peak, ventas=9_000_000, cuota_rel=0.12, monto_rel=1.2,
                       saldo_rel=0.4, caida_trimestre=cai, futuro={"tendencia": fut})
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Comercio con peak de fin de año; {'la tendencia de fondo cae 30% anual y el peak tapa la caída en el último trimestre' if n == 3 else 'tendencia estable: el peak es puro calendario'}; cuota 12% y caja justa.",
                       fenomenos=["caída tapada por peak" if n == 3 else "peak estacional sano"],
                       senales_esperadas=["ventas_en_caida"] if n == 3 else [],
                       gemelo=None if n == 3 else {"de": "P02-c3", "factor": "tendencia de fondo", "mas_riesgoso": "P02-c3"})

# 5 crecimiento con deuda y fijos altos, volatil
r = base.nuevo_set("P02", "c", 5, "crecimiento-apalancado", semilla=2305, rubro="construccion", tendencia=0.55,
                   ventas=14_000_000, gastos_fijos=4_500_000, cuota_rel=0.16, monto_rel=1.0,
                   saldo_rel=0.2, dias_cobro=60, futuro={"tendencia": -0.05, "volatilidad": 1.5})
base.escribir_meta(r, complejidad="media",
                   descripcion="Constructora que crece 55% anual, cobra a 60 días, con fijos de 4,5 M, cuota 16% y caja baja; el crecimiento se detiene y la volatilidad sube.",
                   fenomenos=["crecimiento que quema caja", "cobro lento"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)
