import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P06", "c")

# 1 CxC vencidas grandes por cobranza lenta, cuota media y caja corta
r = base.nuevo_set("P06", "c", 1, "cxc-vencidas-grandes", semilla=6201, rubro="construccion",
                   ventas=14_000_000, dias_cobro=110, share_factura=0.9, reclamadas=0.05,
                   cuota_rel=0.13, monto_rel=1.0, saldo_rel=0.25,
                   futuro={"tendencia": -0.06})
base.escribir_meta(r, complejidad="media",
                   descripcion="Constructora que cobra a 110 días: las cuentas por cobrar vencidas son enormes frente a su caja y a una cuota media; el negocio vende, pero la plata llega tarde.",
                   fenomenos=["CxC vencidas grandes", "cobranza lenta", "caja corta"], senales_esperadas=["T9"], gemelo=None)

# 2 DSO largo con ventas que se enfrían: la cobranza empeora mientras cae el trimestre
r = base.nuevo_set("P06", "c", 2, "dso-creciente-caja-justa", semilla=6202, rubro="servicios_ti",
                   ventas=11_000_000, dias_cobro=80, share_factura=0.95, caida_trimestre=0.88,
                   cuota_rel=0.11, monto_rel=0.9, saldo_rel=0.3,
                   futuro={"tendencia": -0.10, "volatilidad": 1.3})
base.escribir_meta(r, complejidad="media",
                   descripcion="Servicios TI con DSO de 80 días que se alarga, ventas del último trimestre 12 % abajo y caja justa; el cobro lento y la caída aprietan juntos.",
                   fenomenos=["DSO creciente", "caja justa", "ventas del trimestre a la baja"], senales_esperadas=["T9"], gemelo=None)

# 3 y 4 gemelos: misma cobranza lenta; solo cambia la caja de partida
for n, slug, saldo in ((3, "dso-90-caja-justa", 0.2), (4, "dso-90-caja-holgada", 2.5)):
    r = base.nuevo_set("P06", "c", n, slug, semilla=6203, rubro="ferreteria",
                       ventas=12_000_000, dias_cobro=90, share_factura=0.85,
                       cuota_rel=0.12, monto_rel=1.0, saldo_rel=saldo,
                       futuro={"tendencia": -0.04})
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Ferretería que cobra a 90 días con cuota media; {'la caja inicial es corta y el desfase de cobro la agota' if n == 3 else 'la caja inicial es holgada y absorbe el desfase de cobro'}. Solo cambia el saldo de partida.",
                       fenomenos=["DSO largo (90 días)", "caja justa" if n == 3 else "caja holgada"],
                       senales_esperadas=["T9"],
                       gemelo=None if n == 3 else {"de": "P06-c3", "factor": "saldo de caja inicial", "mas_riesgoso": "P06-c3"})

# 5 cobranza lenta pero economía sana: el DSO largo no es riesgo con holgura
r = base.nuevo_set("P06", "c", 5, "cobranza-lenta-economia-sana", semilla=6205, rubro="servicios_ti",
                   ventas=10_000_000, dias_cobro=75, share_factura=0.9, clientes=(0.3, 0.27, 0.23, 0.2),
                   cuota_rel=0.04, monto_rel=0.6, saldo_rel=2.0,
                   futuro={"tendencia": 0.04})
base.escribir_meta(r, complejidad="media",
                   descripcion="Servicios TI con cobro a 75 días pero clientes diversificados, cuota baja y mucha caja; la cobranza lenta es una molestia, no un riesgo de pago.",
                   fenomenos=["DSO largo con holgura", "clientes diversificados"], senales_esperadas=["T9"], gemelo=None)
