import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P07", "b")

# Mismo rubro (ferretería), misma semilla y mismas fracciones; solo cambia la escala de ventas.
COMUN = dict(semilla=7201, rubro="ferreteria", cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.6,
             futuro={"tendencia": 0.0})
ESC = [(1, "3m", 3_000_000), (2, "30m", 30_000_000), (3, "100m", 100_000_000), (4, "400m", 400_000_000)]
for n, tag, v in ESC:
    r = base.nuevo_set("P07", "b", n, f"ferreteria-escala-{tag}", ventas=v, **COMUN)
    g = None if n == 1 else {"de": "P07-b1", "factor": "escala de ventas", "mas_riesgoso": "igual"}
    base.escribir_meta(r, complejidad="baja",
        descripcion=f"Ferretería de {v // 1_000_000} M mensuales con cuota 10 %, monto 1,2 meses y caja 0,6 mes; misma economía relativa en todas las escalas del lote.",
        fenomenos=["escala", "mismo rubro", "economía relativa común"],
        senales_esperadas=[], gemelo=g)

# 5 gemelo de la escala 30 M con deuda más pesada y caja corta
r = base.nuevo_set("P07", "b", 5, "ferreteria-escala-30m-cuota-pesada", semilla=7201, rubro="ferreteria",
                   ventas=30_000_000, cuota_rel=0.20, monto_rel=1.2, saldo_rel=0.15,
                   futuro={"tendencia": -0.10})
base.escribir_meta(r, complejidad="baja",
    descripcion="Ferretería de 30 M como el set 2, pero con cuota de 20 % de ventas, caja casi nula y futuro a la baja: economía real riesgosa a la misma escala.",
    fenomenos=["escala", "cuota pesada", "caja corta", "futuro a la baja"],
    senales_esperadas=["no_cubre_cuota"],
    gemelo={"de": "P07-b2", "factor": "deuda, caja y futuro", "mas_riesgoso": "P07-b5"})
