import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P10", "a")

def mk(n, slug, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P10", "a", n, slug, **p)
    base.escribir_meta(r, complejidad="baja", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# Trío (escalera de deuda vigente): misma semilla y mismo negocio; solo cambia la cuota.
T = dict(semilla=1001, rubro="comercio", ventas=10_000_000, monto=9_000_000, saldo_rel=0.8)
mk(1, "comercio-sin-deuda", "Comercio sin deuda vigente (cuota 0) que pide 9 M.",
   ["sin deuda vigente"], [], cuota=0, **T)
mk(2, "comercio-deuda-media", "Igual a a1 (semilla 1001) salvo cuota vigente de 1,2 M/mes (12 % de ventas).",
   ["deuda vigente media"], [],
   gemelo={"de": "P10-a1", "factor": "cuota vigente (0 vs 12 % de ventas)", "mas_riesgoso": "P10-a2"},
   cuota=1_200_000, **T)
mk(3, "comercio-deuda-alta", "Igual a a1 (semilla 1001) salvo cuota vigente de 3 M/mes (30 % de ventas).",
   ["deuda vigente alta"], ["no_cubre_cuota"],
   gemelo={"de": "P10-a2", "factor": "cuota vigente (12 % vs 30 % de ventas)", "mas_riesgoso": "P10-a3"},
   cuota=3_000_000, **T)

# Par de ventas: mismo negocio y mismo monto pedido; ventas reales distintas.
V = dict(semilla=1004, rubro="servicios_ti", monto=12_000_000, cuota=1_000_000, saldo_banco=6_000_000)
mk(4, "servicios-ventas-bajas", "Servicios TI con ventas de 5 M/mes que piden 12 M con cuota vigente de 1 M.",
   ["ventas bajas frente al monto"], [], ventas=5_000_000, **V)
mk(5, "servicios-ventas-altas", "Igual a a4 (semilla 1004, mismo monto y cuota) salvo ventas de 20 M/mes.",
   ["ventas altas frente al monto"], [],
   gemelo={"de": "P10-a4", "factor": "ventas mensuales (5 M vs 20 M)", "mas_riesgoso": "P10-a4"},
   ventas=20_000_000, **V)
