import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P08", "d")

def mk(n, slug, objetivo, comp, desc, fen, senales, gemelo=None, monto=None, **p):
    if monto is None:
        monto = base.monto_para_dscr(objetivo, **{k: v for k, v in p.items() if k not in ("saldo_rel", "caja_efectivo")})
    r = base.nuevo_set("P08", "d", n, slug, monto=monto, **p)
    base.escribir_meta(r, complejidad=comp, descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)
    return monto

# 1 DSCR 0,97 con caja muy alta: el modelo ve cobertura bajo 1 pero la economia real aguanta
mk(1, "almacen-dscr-0-97-caja-alta", 0.97, "media",
   "Almacén con DSCR visto 0,97 y caja de 3 meses de ventas: justo bajo 1 con colchon.",
   ["DSCR 0,97", "caja alta"], ["no_cubre_cuota"],
   semilla=8401, ventas=10_000_000, rubro="almacen", cuota_rel=0.03, saldo_rel=3.0, caja_efectivo=2_000_000)

# 2 DSCR 1,03 sin caja, con deuda vigente pesada
mk(2, "ferreteria-dscr-1-03-sin-caja", 1.03, "media",
   "Ferretería con DSCR visto 1,03 y casi sin caja, con deuda vigente alta: pasa el borde pero cualquier mes malo la quiebra.",
   ["DSCR 1,03", "sin caja", "deuda vigente alta"], [],
   semilla=8402, ventas=12_000_000, rubro="ferreteria", cuota_rel=0.08, saldo_rel=0.03, caja_efectivo=0,
   futuro={"volatilidad": 1.3})

# 3 y 4 gemelos: mismo monto, solo cambia la caja inicial
m = base.monto_para_dscr(1.02, semilla=8403, ventas=9_000_000, rubro="comercio", cuota_rel=0.05)
mk(3, "comercio-dscr-1-02-sin-caja", 1.02, "media",
   "Comercio con DSCR visto 1,02 y sin caja: gemelo riesgoso del 4.",
   ["DSCR 1,02", "sin caja"], [], monto=m,
   semilla=8403, ventas=9_000_000, rubro="comercio", cuota_rel=0.05, saldo_rel=0.02, caja_efectivo=0)
mk(4, "comercio-dscr-1-02-caja-alta", 1.02, "media",
   "El mismo comercio del 3 con caja de 3 meses de ventas: solo cambia la caja inicial.",
   ["DSCR 1,02", "caja alta"], [], monto=m,
   gemelo={"de": "P08-d3", "factor": "caja inicial (sin caja vs 3 meses)", "mas_riesgoso": "P08-d3"},
   semilla=8403, ventas=9_000_000, rubro="comercio", cuota_rel=0.05, saldo_rel=3.0, caja_efectivo=2_000_000)

# 5 alta: varios bordes a la vez
mk(5, "restaurante-varios-bordes", 1.00, "alta",
   "Restaurante con DSCR visto 1,00, caida del trimestre en 0,70 (borde de T4), declarado/real cerca de 1,10 (borde de T1), "
   "12 meses de historia y poca caja: todos los umbrales a la vez.",
   ["DSCR 1,00", "T4 en 0,70", "T1 cerca de 1,10", "historia de 12 meses", "poca caja"], ["no_cubre_cuota", "T1", "ventas_en_caida"],
   semilla=8405, ventas=11_000_000, rubro="restaurante", cuota_rel=0.06, saldo_rel=0.1, caja_efectivo=200_000,
   caida_trimestre=0.70, declarado_factor=0.91, n_meses=12, pk_share=0.5,
   futuro={"tendencia": -0.1, "volatilidad": 1.2})
