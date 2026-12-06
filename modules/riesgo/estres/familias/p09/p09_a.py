import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P09", "a")

# Caja holgada y economía sana en todos: lo que cambia es una sola señal de conducta.
SANA = dict(ventas=12_000_000, rubro="comercio", cuota_rel=0.03, saldo_rel=2.0, monto_rel=1.0)

def meta(r, desc, fen, senales, gemelo=None):
    base.escribir_meta(r, complejidad="baja", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# 1 socio sancionado (semilla 1901)
r = base.nuevo_set("P09", "a", 1, "ferreteria-socio-sancionado", semilla=1901, socio_sancionado=True, **SANA)
meta(r, "Comercio con caja holgada y socio jurídico sancionado por la CMF.", ["socio sancionado", "caja holgada"], ["G1"])

# 2 subdeclaración
r = base.nuevo_set("P09", "a", 2, "libreria-subdeclara", semilla=1902, declarado_factor=0.7, **SANA)
meta(r, "Comercio con caja holgada que declara al SII el 70 % de lo que vende.", ["subdeclaración 30 %", "caja holgada"], ["T1"])

# 3 sentencias civiles
r = base.nuevo_set("P09", "a", 3, "taller-sentencias", semilla=1903, sentencias=2, **SANA)
meta(r, "Comercio con caja holgada y dos sentencias civiles contra la razón social.", ["2 sentencias civiles", "caja holgada"], [])

# 4 TGR sin convenio (semilla 1904)
r = base.nuevo_set("P09", "a", 4, "panaderia-tgr-sin-convenio", semilla=1904, tgr_deuda=4_000_000, **SANA)
meta(r, "Comercio con caja holgada y deuda con la TGR sin convenio.", ["TGR sin convenio", "caja holgada"], [])

# 5 gemelo de a4: mismo negocio, sin TGR, con atrasos a proveedores
r = base.nuevo_set("P09", "a", 5, "panaderia-atrasos-proveedores", semilla=1904, prob_atraso=0.5, **SANA)
meta(r, "Igual a a4 (semilla 1904) salvo que no debe a la TGR y paga la mitad de las facturas de proveedores con 42 días de atraso.",
     ["atrasos a proveedores 50 %", "caja holgada"], [],
     gemelo={"de": "P09-a4", "factor": "TGR sin convenio vs atrasos a proveedores", "mas_riesgoso": "P09-a5"})
