import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P09", "b")

def mk(n, slug, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P09", "b", n, slug, **p)
    base.escribir_meta(r, complejidad="baja", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# 1 y 2: flujo justo; solo cambia el perfil de conducta
justo = dict(semilla=1901, ventas=10_000_000, rubro="comercio", cuota_rel=0.10, saldo_rel=0.4, monto_rel=0.8)
mk(1, "almacen-flujo-justo-impecable", "Almacén con flujo justo (cuota 10 % de ventas, caja baja) y conducta impecable.",
   ["flujo justo", "conducta impecable"], [], conducta={"perfil": "impecable"}, **justo)
mk(2, "almacen-flujo-justo-normal", "Igual a b1 (semilla 1901) salvo conducta normal en vez de impecable.",
   ["flujo justo", "conducta normal"], [],
   gemelo={"de": "P09-b1", "factor": "conducta (impecable vs normal)", "mas_riesgoso": "P09-b2"},
   conducta={"perfil": "normal"}, **justo)
# 3 y 4: convenio TGR al día vs atrasado
tgr = dict(semilla=1902, ventas=12_000_000, rubro="ferreteria", cuota_rel=0.04, saldo_rel=0.6, monto_rel=0.9)
mk(3, "ferreteria-convenio-tgr-al-dia", "Ferretería con convenio de pago con la TGR (cuota 300.000/mes) al día.",
   ["convenio TGR al día"], [], tgr_convenio={"total": 6_000_000, "cuota": 300_000, "atrasado": False}, **tgr)
mk(4, "ferreteria-convenio-tgr-atrasado", "Igual a b3 (semilla 1902) salvo que el convenio con la TGR está atrasado.",
   ["convenio TGR atrasado"], ["T6"],
   gemelo={"de": "P09-b3", "factor": "convenio TGR (al día vs atrasado)", "mas_riesgoso": "P09-b4"},
   tgr_convenio={"total": 6_000_000, "cuota": 300_000, "atrasado": True}, **tgr)
# 5 impecable con caja justa y deuda mediana
mk(5, "taller-impecable-caja-justa", "Taller con deuda mediana, caja justa y conducta impecable; sin señales de conducta.",
   ["flujo justo", "conducta impecable"], [], semilla=1905, ventas=8_000_000, rubro="servicios_ti",
   cuota_rel=0.08, saldo_rel=0.5, monto_rel=0.7, conducta={"perfil": "impecable"})
