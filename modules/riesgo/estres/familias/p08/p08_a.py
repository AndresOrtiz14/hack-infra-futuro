import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P08", "a")

def dscr_set(n, slug, semilla, objetivo, desc, fen, senales, gemelo=None, **p):
    monto = base.monto_para_dscr(objetivo, semilla=semilla, **p)
    r = base.nuevo_set("P08", "a", n, slug, semilla=semilla, monto=monto, **p)
    base.escribir_meta(r, complejidad="baja", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# 1 DSCR visto exactamente 1,0, caja normal
dscr_set(1, "ferreteria-dscr-1-00", 1801, 1.00, "Ferretería con monto calzado para que el DSCR que ve V6 sea 1,00.",
         ["DSCR visto 1,00"], ["no_cubre_cuota"], ventas=12_000_000, rubro="ferreteria", cuota_rel=0.04, saldo_rel=0.8)
# 2 DSCR 1,2
dscr_set(2, "libreria-dscr-1-20", 1802, 1.20, "Librería con DSCR visto 1,20, en el borde del umbral de cobertura ajustada.",
         ["DSCR visto 1,20"], [], ventas=9_000_000, rubro="comercio", cuota_rel=0.05, saldo_rel=1.0)
# 3 DSCR 1,25
dscr_set(3, "taller-dscr-1-25", 1803, 1.25, "Taller mecánico con DSCR visto 1,25, justo en el borde del tramo siguiente.",
         ["DSCR visto 1,25"], [], ventas=10_000_000, rubro="servicios_ti", cuota_rel=0.03, saldo_rel=0.9)
# 4 y 5 gemelos a +-0,01 de 1,0 (misma semilla, mismo negocio, solo cambia el monto)
for n, slug, obj in ((4, "panaderia-dscr-0-99", 0.99), (5, "panaderia-dscr-1-01", 1.01)):
    dscr_set(n, slug, 1804, obj, f"Panadería con DSCR visto {obj:.2f}: un centésimo de {'debajo' if obj < 1 else 'encima'} del 1,0.",
             [f"DSCR visto {obj:.2f}", "borde de 1,0"], ["no_cubre_cuota"] if obj < 1 else [],
             gemelo=None if n == 4 else {"de": "P08-a4", "factor": "monto (DSCR 0,99 vs 1,01)", "mas_riesgoso": "igual"},
             ventas=8_000_000, rubro="panaderia", cuota_rel=0.04, saldo_rel=0.8)
