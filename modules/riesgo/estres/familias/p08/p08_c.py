import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P08", "c")

# Bordes de T4 (ultimo trimestre / promedio 12m < 0,70) y de T1 (Payku sobre SII > 10 %): factores a ambos lados.
A = dict(semilla=8301, rubro="comercio", ventas=12_000_000, tendencia=0.04, estacional="plano", cuota_rel=0.06, saldo_rel=0.9)
B = dict(semilla=8302, rubro="almacen", ventas=8_000_000, tendencia=0.03, estacional="plano", pk_share=0.6,
         cuota_rel=0.05, saldo_rel=0.9)

def mk(n, slug, P, dscr, desc, fen, sen, gem, **extra):
    q = dict(P, **extra)
    r = base.nuevo_set("P08", "c", n, slug, monto=base.monto_para_dscr(dscr, **q), **q)
    base.escribir_meta(r, complejidad="media", descripcion=desc, fenomenos=fen, senales_esperadas=sen, gemelo=gem)

mk(1, "t4-justo-sobre", A, 1.5, "Ventas del ultimo trimestre en 0,74 de lo normal: justo sobre el borde de T4; DSCR visto ~1,5.",
   ["borde T4 sin activar", "caida_trimestre 0,74"], [], None, caida_trimestre=0.74)
mk(2, "t4-justo-bajo", A, 1.5, "Misma pyme que c1 con caida_trimestre 0,66: cruza el borde de T4.",
   ["borde T4 activado", "caida_trimestre 0,66"], ["T4", "ventas_en_caida"],
   {"de": "P08-c1", "factor": "caida del trimestre (0,74 vs 0,66)", "mas_riesgoso": "P08-c2"}, caida_trimestre=0.66)
mk(3, "t1-justo-bajo-10", B, 1.5, "Payku 60 % de las ventas y declarado al SII 0,92 de lo real: Payku ~8,7 % sobre el SII, bajo el borde de T1.",
   ["borde T1 sin activar", "declarado_factor 0,92"], [], None, declarado_factor=0.92)
mk(4, "t1-justo-sobre-10", B, 1.5, "Misma pyme que c3 con declarado 0,89: Payku ~12 % sobre el SII, cruza el borde de T1.",
   ["borde T1 activado", "declarado_factor 0,89"], ["T1"],
   {"de": "P08-c3", "factor": "declarado al SII (0,92 vs 0,89)", "mas_riesgoso": "P08-c4"}, declarado_factor=0.89)
mk(5, "t4-t1-en-el-borde", dict(A, semilla=8303, pk_share=0.6, ventas=10_000_000), 1.15,
   "Ambos bordes juntos: caida_trimestre 0,70 y declarado 0,90 con Payku al 60 %; DSCR visto ~1,15 y caja justa.",
   ["T4 en el borde exacto", "T1 en el borde", "DSCR cerca de 1,2"], ["T1", "T4", "ventas_en_caida", "T10"], None,
   caida_trimestre=0.70, declarado_factor=0.90, saldo_rel=0.3)
