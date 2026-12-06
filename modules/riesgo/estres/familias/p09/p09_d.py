import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P09", "d")

def mk(n, slug, comp, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P09", "d", n, slug, **p)
    base.escribir_meta(r, complejidad=comp, descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# 1 y 2: varias señales de conducta con DSCR bueno vs. sin señales (gemelos)
a = dict(semilla=1931, ventas=15_000_000, rubro="servicios_ti", cuota_rel=0.05, saldo_rel=1.0, monto_rel=0.7)
mk(1, "ti-senales-conducta-dscr-bueno", "media",
   "Servicios TI con DSCR holgado y tres señales de conducta: socio sancionado, 2 sentencias y deuda TGR sin convenio.",
   ["DSCR bueno", "socio sancionado", "sentencias", "TGR sin convenio"], ["G1", "T6"],
   socio_sancionado=True, sentencias=2, tgr_deuda=2_500_000, **a)
mk(2, "ti-sin-senales-dscr-bueno", "media",
   "Igual a d1 (semilla 1931) sin socio sancionado, sentencias ni deuda TGR.",
   ["DSCR bueno", "sin señales de conducta"], [],
   gemelo={"de": "P09-d1", "factor": "señales de conducta (tres vs ninguna)", "mas_riesgoso": "P09-d1"}, **a)
# 3: atrasos a proveedores + subdeclaración, caja holgada
mk(3, "comercio-atrasos-subdeclara", "media",
   "Comercio con caja holgada y DSCR bueno, 40 % de facturas de proveedores pagadas tarde y declara 75 % de lo que vende.",
   ["atrasos a proveedores", "subdeclaración", "DSCR bueno"], ["T1"],
   semilla=1933, ventas=12_000_000, rubro="comercio", cuota_rel=0.06, saldo_rel=1.5, monto_rel=0.8,
   prob_atraso=0.4, declarado_factor=0.75)
# 4: perfil malo con sentencias y TGR, números buenos
mk(4, "restaurante-perfil-malo-numeros-buenos", "media",
   "Restaurante con ventas estables y DSCR bueno, pero perfil de pago malo, 3 sentencias y deuda TGR sin convenio.",
   ["conducta mala", "sentencias", "TGR sin convenio", "DSCR bueno"], ["G1", "T6"],
   semilla=1934, ventas=9_000_000, rubro="restaurante", cuota_rel=0.05, saldo_rel=0.9, monto_rel=0.8,
   sentencias=3, tgr_deuda=3_000_000, conducta={"perfil": "mala"})
# 5 (alta): conducta mala + payku_no_llega + omite compras + subdeclara
mk(5, "ferreteria-mala-payku-desvia-omite", "alta",
   "Ferretería con perfil malo, 30 % de los cobros Payku desviados a otra cuenta, compras del SII que el ERP omite, "
   "subdeclaración y atrasos a proveedores; el DSCR declarado parece aceptable.",
   ["conducta mala", "payku_no_llega", "ERP omite compras", "subdeclaración", "atrasos"], ["T1", "T2", "T3"],
   semilla=1935, ventas=14_000_000, rubro="ferreteria", cuota_rel=0.07, saldo_rel=0.6, monto_rel=0.9,
   payku_no_llega=0.3, erp_omite_compras=True, declarado_factor=0.8, prob_atraso=0.3,
   conducta={"perfil": "mala"})
