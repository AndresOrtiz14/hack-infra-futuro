import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P02", "d")

# 1 y 2 gemelos: caída del trimestre 0,7 con buena historia; el futuro rebota o persiste
for n, slug, fut in ((1, "caida-rebota", {"tendencia": 0.10}), (2, "caida-persiste", {"tendencia": -0.25})):
    r = base.nuevo_set("P02", "d", n, slug, semilla=2401, rubro="comercio", tendencia=0.18,
                       ventas=10_000_000, caida_trimestre=0.7, cuota_rel=0.12, monto_rel=1.2, saldo_rel=0.3,
                       futuro=fut)
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Comercio con buena historia (+18% anual) y ventas de sep-nov a 70% del nivel; el futuro {'rebota' if n == 1 else 'sigue cayendo 25% anual'}.",
                       fenomenos=["caída del último trimestre con buena historia", "futuro rebota" if n == 1 else "futuro persiste"],
                       senales_esperadas=["ventas_en_caida"],
                       gemelo=None if n == 1 else {"de": "P02-d1", "factor": "futuro (rebote vs persistencia)", "mas_riesgoso": "P02-d2"})

# 3 caída 0,6 con cuota pesada y caja corta
r = base.nuevo_set("P02", "d", 3, "caida-fuerte-cuota-alta", semilla=2403, rubro="restaurante", tendencia=0.12,
                   ventas=8_000_000, caida_trimestre=0.6, cuota_rel=0.22, monto_rel=1.3, saldo_rel=0.3,
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="media", descripcion="Restaurante con buena historia, ventas a 60% en el último trimestre, cuota de 22% de ventas y caja corta.",
                   fenomenos=["caída fuerte", "cuota pesada", "caja corta"],
                   senales_esperadas=["ventas_en_caida", "no_cubre_cuota"], gemelo=None)

# 4 caída 0,8 con colchón de caja
r = base.nuevo_set("P02", "d", 4, "caida-leve-con-colchon", semilla=2404, rubro="servicios_ti", tendencia=0.20,
                   ventas=12_000_000, caida_trimestre=0.8, cuota_rel=0.06, monto_rel=1.0, saldo_rel=2.0,
                   futuro={"tendencia": 0.0})
base.escribir_meta(r, complejidad="media", descripcion="Servicios TI con +20% anual, ventas a 80% el último trimestre, cuota baja y caja de 2x ventas.",
                   fenomenos=["caída leve con colchón de caja"], senales_esperadas=["ventas_en_caida"], gemelo=None)

# 5 alta: recuperación aparente + recesión futura
r = base.nuevo_set("P02", "d", 5, "recuperacion-aparente-recesion", semilla=2405, rubro="construccion", tendencia=0.30,
                   ventas=15_000_000, caida_trimestre=1.0, cuota_rel=0.14, monto_rel=1.5, saldo_rel=0.4,
                   gastos_fijos=1_500_000, estacional="plano",
                   futuro={"tendencia": 0.0, "recesion": {"inicio": 3, "meses": 6, "caida": 0.4}, "volatilidad": 1.5})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Constructora con crecimiento de 30% anual que parece recuperación, gastos fijos de 1,5M, cuota 14% y caja corta; recesión de 6 meses con -40% desde el mes 3.",
                   fenomenos=["recuperación aparente", "recesión futura", "volatilidad alta", "gastos fijos"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)
