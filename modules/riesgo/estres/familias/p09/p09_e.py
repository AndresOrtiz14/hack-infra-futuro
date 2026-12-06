import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P09", "e")

def mk(n, slug, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P09", "e", n, slug, **p)
    base.escribir_meta(r, complejidad="alta", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# 1 y 2: flujo justo con señales mixtas; solo cambia la conducta (impecable vs mala)
a = dict(semilla=1951, rubro="ferreteria", ventas=14_000_000, cuota_rel=0.04, saldo_rel=0.6, monto_rel=0.6,
         tgr_convenio={"total": 8_000_000, "cuota": 150_000, "atrasado": False}, sentencias=1, prob_atraso=0.2)
mk(1, "ferreteria-flujo-justo-conducta-impecable",
   "Ferretería con flujo justo, convenio TGR al día, una sentencia y atrasos leves a proveedores; conducta impecable.",
   ["flujo justo", "señales mixtas", "conducta impecable"], [], conducta={"perfil": "impecable"}, **a)
mk(2, "ferreteria-flujo-justo-conducta-mala",
   "Igual a e1 (semilla 1951) salvo conducta mala en vez de impecable.",
   ["flujo justo", "señales mixtas", "conducta mala"], [],
   gemelo={"de": "P09-e1", "factor": "conducta (impecable vs mala)", "mas_riesgoso": "P09-e2"},
   conducta={"perfil": "mala"}, **a)
# 3 y 4: números buenos; fraudulenta vs normal, con subdeclaración y socio sancionado
b = dict(semilla=1953, rubro="servicios_ti", ventas=20_000_000, cuota_rel=0.03, saldo_rel=1.2, monto_rel=0.6,
         declarado_factor=0.8, socio_sancionado=True, garantia={"valor": 60_000_000, "tipo": "hipoteca"})
mk(3, "servicios-numeros-buenos-conducta-normal",
   "Servicios TI con cifras sólidas y garantía, pero subdeclara al SII (80 %) y tiene un socio sancionado; conducta normal.",
   ["números buenos", "subdeclaración", "socio sancionado"], ["T6"], conducta={"perfil": "normal"}, **b)
mk(4, "servicios-numeros-buenos-conducta-fraudulenta",
   "Igual a e3 (semilla 1953) salvo perfil fraudulento.",
   ["números buenos", "subdeclaración", "socio sancionado", "conducta fraudulenta"], ["T6"],
   gemelo={"de": "P09-e3", "factor": "conducta (normal vs fraudulenta)", "mas_riesgoso": "P09-e4"},
   conducta={"perfil": "fraudulenta"}, **b)
# 5: todo junto, riesgo real alto
mk(5, "restaurante-todo-junto-riesgo-alto",
   "Restaurante con conducta mala, Payku que no llega, compras omitidas, TGR sin convenio, atrasos y caída futura de ventas.",
   ["conducta mala", "payku_no_llega", "omite compras", "TGR sin convenio", "caída futura"], ["T6"],
   semilla=1955, rubro="restaurante", ventas=9_000_000, cuota_rel=0.15, saldo_rel=0.25, monto_rel=1.2,
   payku_no_llega=0.3, erp_omite_compras=True, tgr_deuda=3_000_000, prob_atraso=0.4, sentencias=2,
   conducta={"perfil": "mala"}, futuro={"tendencia": -0.15, "recesion": {"inicio": 3, "meses": 4, "caida": 0.25}})
