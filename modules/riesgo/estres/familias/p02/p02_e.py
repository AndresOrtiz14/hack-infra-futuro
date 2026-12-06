import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P02", "e")

# 1 y 2 gemelos: crecimiento + peak, con y sin perdida del cliente principal en el futuro
for n, slug, fut in ((1, "crecimiento-pierde-cliente", {"tendencia": -0.05, "pierde_cliente": {"mes": 3, "fraccion": 1.0}, "nivel_factor": 0.95}),
                     (2, "crecimiento-mantiene-cliente", {"tendencia": -0.05, "nivel_factor": 0.95})):
    r = base.nuevo_set("P02", "e", n, slug, semilla=2501, rubro="servicios_ti", tendencia=0.45,
                       ventas=12_000_000, gastos_fijos=3_300_000, clientes=(0.55, 0.20, 0.15, 0.10),
                       cuota_rel=0.10, monto_rel=1.1, saldo_rel=0.3, dias_cobro=45, futuro=fut)
    base.escribir_meta(r, complejidad="alta",
                       descripcion=f"Servicios TI con +45% anual, un cliente con 55% de las facturas y fijos de 3,3 M, cuota 10%, caja 0,3x; a futuro la tendencia gira a -5% y el nivel baja 5%{'; el cliente principal se va en el mes 3' if n == 1 else '; el cliente principal se queda'}.",
                       fenomenos=["crecimiento con concentración", "pérdida del cliente principal" if n == 1 else "cliente principal retenido", "nivel futuro menor"],
                       senales_esperadas=["T12"] if False else [],
                       gemelo=None if n == 1 else {"de": "P02-e1", "factor": "pérdida del cliente principal", "mas_riesgoso": "P02-e1"})

# 3 recuperacion aparente + recesion futura + nivel_factor
r = base.nuevo_set("P02", "e", 3, "recuperacion-aparente-recesion", semilla=2503, rubro="comercio", tendencia=-0.15,
                   ventas=10_000_000, caida_trimestre=1.15, gastos_fijos=1_500_000, cuota_rel=0.14, monto_rel=1.1,
                   saldo_rel=0.3, futuro={"tendencia": -0.15, "recesion": {"inicio": 2, "meses": 6, "caida": 0.30}, "nivel_factor": 0.85})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Comercio de tendencia de fondo -15% con un rebote de 15% en el último trimestre; a futuro viene una recesión de 6 meses con caída de 30% y nivel 15% menor; cuota 14%.",
                   fenomenos=["recuperación aparente", "recesión futura"],
                   senales_esperadas=[], gemelo=None)

# 4 meseta con cliente que se va y caida futura
r = base.nuevo_set("P02", "e", 4, "meseta-pierde-cliente-ancla", semilla=2504, rubro="servicios_ti", tendencia=0.0,
                   ventas=15_000_000, gastos_fijos=3_000_000, clientes=(0.70, 0.15, 0.10, 0.05),
                   cuota_rel=0.10, monto_rel=1.0, saldo_rel=0.3, dias_cobro=60,
                   futuro={"tendencia": -0.10, "volatilidad": 1.4, "pierde_cliente": {"mes": 4, "fraccion": 0.6}, "nivel_factor": 0.95})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Servicios TI estable con un cliente ancla de 70% que se reduce 60% en el mes 4, fijos de 3 M, cobro a 60 días, cuota 10%, caja 0,3x; la tendencia futura es -10% con más volatilidad.",
                   fenomenos=["meseta estable en apariencia", "pérdida del cliente ancla", "cobro lento"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)

# 5 crecimiento sano que se mantiene: control donde las combinaciones no pegan
r = base.nuevo_set("P02", "e", 5, "crecimiento-sano-control", semilla=2505, rubro="servicios_ti", tendencia=0.30,
                   ventas=11_000_000, gastos_fijos=1_500_000, clientes=(0.30, 0.28, 0.22, 0.20),
                   cuota_rel=0.06, monto_rel=0.9, saldo_rel=1.2,
                   futuro={"tendencia": 0.10, "nivel_factor": 1.0})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Servicios TI con +30% anual, clientes repartidos, cuota 6% y colchón de caja de 1,2x ventas; a futuro el crecimiento baja a 10% sin pérdidas. Control: tendencia fuerte combinada con economía sana, no debería quedar mal calificada.",
                   fenomenos=["crecimiento sostenido", "control sano"],
                   senales_esperadas=[], gemelo=None)
