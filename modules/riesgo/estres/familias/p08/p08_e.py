import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P08", "e")


def dscr_set(n, slug, semilla, objetivo, desc, fen, senales, gemelo=None, **p):
    monto = base.monto_para_dscr(objetivo, semilla=semilla, **p)
    r = base.nuevo_set("P08", "e", n, slug, semilla=semilla, monto=monto, **p)
    base.escribir_meta(r, complejidad="alta", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)


# Par 1-2: DSCR visto 0,97 vs 1,03 con caja delgada, deuda vigente alta y TGR atrasada (economía frágil en ambos lados)
base1 = dict(ventas=10_000_000, rubro="restaurante", cuota_rel=0.10, saldo_rel=0.05, caja_efectivo=200_000,
             tgr_convenio={"total": 6_000_000, "cuota": 400_000, "atrasado": True},
             futuro={"tendencia": -0.15, "volatilidad": 1.3})
dscr_set(1, "restaurante-dscr-0-97-sin-caja", 1851, 0.97,
         "Restaurante con caja delgada, cuota vigente alta y convenio TGR atrasado; DSCR visto 0,97, justo bajo 1.",
         ["DSCR 0,97", "caja delgada", "TGR atrasada"], ["no_cubre_cuota", "T1"], **base1)
dscr_set(2, "restaurante-dscr-1-03-sin-caja", 1851, 1.03,
         "Gemelo del anterior: mismo negocio frágil, monto menor para un DSCR visto de 1,03, justo sobre 1.",
         ["DSCR 1,03", "caja delgada", "TGR atrasada"], [],
         gemelo={"de": "P08-e1", "factor": "monto (DSCR 0,97 vs 1,03)", "mas_riesgoso": "igual"}, **base1)

# Par 3-4: historia de 11 vs 12 meses, misma economía en caída y con recesión futura
base3 = dict(ventas=9_000_000, rubro="construccion", cuota_rel=0.08, saldo_rel=0.1, caida_trimestre=0.72,
             prob_atraso=0.3, futuro={"recesion": {"inicio": 2, "meses": 5, "caida": 0.3}})
for n, nm, nmes in ((3, "11", 11), (4, "12", 12)):
    dscr_set(n, f"constructora-historia-{nm}m-en-caida", 1853, 1.05,
             f"Constructora en caída (T4 cerca de 0,70), con atrasos a proveedores y recesión futura; {nm} meses de historia.",
             [f"historia {nm} meses", "borde T12", "caída del trimestre 0,72"], ["ventas_en_caida"],
             gemelo=None if n == 3 else {"de": "P08-e3", "factor": "historia (11 vs 12 meses)", "mas_riesgoso": "igual"},
             n_meses=nmes, **base3)

# 5: varios bordes a la vez
dscr_set(5, "ferreteria-varios-bordes", 1855, 1.00,
         "Ferretería con DSCR visto 1,00, caída de trimestre 0,70, declarado 0,90 de lo real, 12 meses y Payku cerca de 1,10 de T1; deuda alta y caja casi nula.",
         ["DSCR 1,00", "T4 en 0,70", "declarado 0,90", "historia 12 meses"], ["no_cubre_cuota", "ventas_en_caida"],
         ventas=11_000_000, rubro="ferreteria", cuota_rel=0.12, saldo_rel=0.03, caida_trimestre=0.70,
         declarado_factor=0.90, n_meses=12, pk_share=0.35, tgr_deuda=3_000_000,
         futuro={"tendencia": -0.2, "recesion": {"inicio": 3, "meses": 4, "caida": 0.25}})
