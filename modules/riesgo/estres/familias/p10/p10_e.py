import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P10", "e")

def mk(n, slug, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P10", "e", n, slug, **p)
    base.escribir_meta(r, complejidad="alta", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# Trío (escalera de monto solicitado): misma semilla; solo cambia el monto. Negocio con deuda vigente, caja justa y
# recesión futura oculta: pedir más aprieta la cuota nueva (2 % mensual) hasta quebrar la caja.
T = dict(semilla=1051, rubro="comercio", ventas=10_000_000, cuota=1_800_000, saldo_rel=0.4, tendencia=0.0,
         futuro={"recesion": {"inicio": 3, "meses": 5, "caida": 0.2}})
mk(1, "comercio-pide-poco", "Comercio de 10 M/mes con cuota vigente 1,8 M y recesión futura oculta; pide 3 M (cuota nueva 60 mil).",
   ["monto chico frente a la capacidad", "recesión futura oculta", "deuda vigente alta"], [],
   monto=3_000_000, **T)
mk(2, "comercio-pide-medio", "Igual a e1 (semilla 1051) salvo que pide 15 M.",
   ["monto medio que consume el margen", "recesión futura oculta"], ["no_cubre_cuota"],
   gemelo={"de": "P10-e1", "factor": "monto solicitado (3 M vs 15 M)", "mas_riesgoso": "P10-e2"},
   monto=15_000_000, **T)
mk(3, "comercio-pide-mucho", "Igual a e1 (semilla 1051) salvo que pide 40 M (4 veces las ventas mensuales).",
   ["monto desproporcionado", "recesión futura oculta", "cuota nueva que rompe la caja"], ["no_cubre_cuota"],
   gemelo={"de": "P10-e2", "factor": "monto solicitado (15 M vs 40 M)", "mas_riesgoso": "P10-e3"},
   monto=40_000_000, **T)

# Par de subdeclaración: mismo negocio con deuda y caja justa; en e5 declara al SII solo 55 % de lo que vende.
S = dict(semilla=1054, rubro="servicios_ti", ventas=14_000_000, share_factura=0.7, cuota=2_500_000, monto=14_000_000,
         saldo_rel=0.3, tgr_deuda=3_000_000, futuro={"tendencia": -0.15})
mk(4, "servicios-declara-todo", "Servicios TI de 14 M/mes, cuota vigente 2,5 M, deuda TGR 3 M y caída futura; declara todo al SII, pide 14 M.",
   ["declaración completa", "caja justa", "deuda TGR", "tendencia futura negativa"], ["capacidad_sin_verificar"],
   declarado_factor=1.0, **S)
mk(5, "servicios-subdeclara", "Igual a e4 (semilla 1054) salvo que declara al SII solo 55 % de las ventas reales.",
   ["subdeclaración de ventas", "caja justa", "deuda TGR", "tendencia futura negativa"], ["capacidad_sin_verificar"],
   gemelo={"de": "P10-e4", "factor": "subdeclaración al SII (100 % vs 55 %)", "mas_riesgoso": "P10-e5"},
   declarado_factor=0.55, **S)
