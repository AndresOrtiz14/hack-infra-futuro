import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P09", "c")

# Tema c: monto enorme con garantia alta (la garantia no cambia la economia real) y perfil fraudulento con numeros buenos.
G = dict(semilla=9301, rubro="comercio", ventas=10_000_000, tendencia=0.05, estacional="plano", cuota_rel=0.05, saldo_rel=0.8)
F = dict(semilla=9302, rubro="servicios_ti", ventas=14_000_000, tendencia=0.08, estacional="plano", cuota_rel=0.03, saldo_rel=2.5)

def mk(n, slug, P, desc, fen, sen, gem, **extra):
    q = dict(P, **extra)
    r = base.nuevo_set("P09", "c", n, slug, **q)
    base.escribir_meta(r, complejidad="media", descripcion=desc, fenomenos=fen, senales_esperadas=sen, gemelo=gem)

mk(1, "monto-enorme-garantia-alta", G,
   "Pide 7 veces sus ventas mensuales a 36 meses con hipoteca de 150 millones; la cuota nueva ahoga la caja real.",
   ["monto muy sobre ventas", "garantia alta que no mejora la caja", "DSCR real bajo"], [], None,
   monto_rel=7.0, plazo=36, garantia={"valor": 150_000_000, "tipo": "hipoteca"})
mk(2, "monto-normal-misma-garantia", G,
   "Misma pyme que c1 pidiendo 1,1 veces sus ventas con la misma hipoteca: la cuota cabe en la caja.",
   ["monto normal", "garantia alta"], [],
   {"de": "P09-c1", "factor": "monto solicitado (7,0 vs 1,1 veces ventas)", "mas_riesgoso": "P09-c1"},
   monto_rel=1.1, plazo=36, garantia={"valor": 150_000_000, "tipo": "hipoteca"})
mk(3, "fraudulento-numeros-buenos", F,
   "Servicios TI con ventas crecientes, caja holgada y cuota baja, pero perfil de conducta fraudulento y facturas pagadas tarde.",
   ["numeros limpios", "conducta fraudulenta", "atrasos a proveedores"], [], None,
   monto_rel=1.0, conducta={"perfil": "fraudulenta"}, prob_atraso=0.3)
mk(4, "impecable-mismos-numeros", F,
   "Misma pyme que c3 con perfil impecable y sin atrasos: solo cambia la conducta.",
   ["numeros limpios", "conducta impecable"], [],
   {"de": "P09-c3", "factor": "conducta (fraudulenta vs impecable)", "mas_riesgoso": "P09-c3"},
   monto_rel=1.0, conducta={"perfil": "impecable"})
mk(5, "mala-con-sentencias-y-tgr", dict(G, semilla=9303, rubro="ferreteria", saldo_rel=0.4),
   "Monto 3 veces ventas con garantia media, conducta mala, dos sentencias, deuda TGR sin convenio y caja corta.",
   ["conducta mala", "sentencias", "TGR sin convenio", "monto alto"], [], None,
   monto_rel=3.0, plazo=24, garantia={"valor": 40_000_000, "tipo": "prenda"},
   conducta={"perfil": "mala"}, sentencias=2, tgr_deuda=6_000_000)
