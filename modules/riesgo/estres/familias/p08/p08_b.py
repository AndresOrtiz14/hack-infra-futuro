import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P08", "b")

# Misma economía sana (semilla 8201, DSCR visto ~1,6, caja normal) con 5, 6, 11, 12 y 13 meses de historia.
# Los bordes de historia de V6 son 6 y 12 meses; la verdad no cambia con el largo de la historia.
P = dict(semilla=8201, rubro="comercio", ventas=9_000_000, tendencia=0.05, cuota_rel=0.05, saldo_rel=0.9)
casos = [(1, "historia-5-meses", 5), (2, "historia-6-meses", 6), (3, "historia-11-meses", 11),
         (4, "historia-12-meses", 12), (5, "historia-13-meses", 13)]
for n, slug, meses in casos:
    q = dict(P, n_meses=meses)
    monto = base.monto_para_dscr(1.6, **q)
    r = base.nuevo_set("P08", "b", n, slug, monto=monto, **q)
    gem = None
    if n == 2:
        gem = {"de": "P08-b1", "factor": "meses de historia (5 vs 6)", "mas_riesgoso": "igual"}
    elif n == 5:
        gem = {"de": "P08-b4", "factor": "meses de historia (12 vs 13)", "mas_riesgoso": "igual"}
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Misma pyme sana con {meses} meses de historia; DSCR visto ~1,6 y caja normal.",
                       fenomenos=["borde de historia corta", f"{meses} meses"],
                       senales_esperadas=[], gemelo=gem)
