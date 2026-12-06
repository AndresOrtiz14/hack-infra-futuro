import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P06", "d")

CONC = (0.7, 0.15, 0.1, 0.05)

# 1 y 2: gemelos, misma semilla; solo cambia la cesión a factoring
for n, slug, ced in ((1, "conc-dso-sin-factoring", 0.0), (2, "conc-dso-con-factoring", 0.4)):
    r = base.nuevo_set("P06", "d", n, slug, semilla=1641, rubro="servicios_ti", ventas=14_000_000,
                       share_factura=0.9, clientes=CONC, dias_cobro=90, cedido=ced,
                       cuota_rel=0.19, monto_rel=0.9, saldo_rel=0.3)
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Servicios TI con cliente principal del 70 %, cobro a 90 días y {'sin cesión' if ced == 0 else '40 % de las ventas cedido a factoring (2 %/mes)'}; cuota 19 %, caja de 0,3 meses.",
                       fenomenos=["concentración alta", "DSO largo"] + (["factoring alto"] if ced else []),
                       senales_esperadas=["T9"] + (["T8"] if ced else []),
                       gemelo=None if n == 1 else {"de": "P06-d1", "factor": "factoring 40 % vs 0", "mas_riesgoso": "P06-d2"})

# 3 concentración + DSO largo + factoring moderado, caja justa
r = base.nuevo_set("P06", "d", 3, "triple-presion-caja-justa", semilla=1643, rubro="construccion", ventas=20_000_000,
                   share_factura=0.95, clientes=(0.6, 0.2, 0.12, 0.08), dias_cobro=120, cedido=0.35,
                   cuota_rel=0.12, monto_rel=0.8, saldo_rel=0.3)
base.escribir_meta(r, complejidad="media",
                   descripcion="Construcción con cliente mayor 60 %, cobro a 120 días, 35 % cedido a factoring, cuota 12 % y caja de 0,3 meses: las tres presiones juntas.",
                   fenomenos=["concentración alta", "DSO muy largo", "factoring alto", "caja justa"],
                   senales_esperadas=["T8", "T9"], gemelo=None)

# 4 las mismas señales, pero economía holgada
r = base.nuevo_set("P06", "d", 4, "senales-pero-holgada", semilla=1644, rubro="servicios_ti", ventas=14_000_000,
                   share_factura=0.9, clientes=CONC, dias_cobro=90, cedido=0.35,
                   cuota_rel=0.02, monto_rel=0.3, saldo_rel=4.0)
base.escribir_meta(r, complejidad="media",
                   descripcion="Concentración 70 %, DSO 90 y 35 % cedido, pero con cuota 2 %, monto bajo y caja de 4 meses: levanta señales y aun así la economía aguanta.",
                   fenomenos=["concentración alta", "DSO largo", "factoring alto", "caja holgada"],
                   senales_esperadas=["T8", "T9"], gemelo=None)

# 5 alta: cliente principal que se pierde con DSCR justo, DSO largo y factoring
r = base.nuevo_set("P06", "d", 5, "ancla-se-pierde-dscr-justo", semilla=1645, rubro="servicios_ti", ventas=16_000_000,
                   share_factura=0.9, clientes=(0.65, 0.15, 0.12, 0.08), dias_cobro=75, cedido=0.2,
                   cuota_rel=0.28, monto_rel=1.0, saldo_rel=0.2,
                   futuro={"pierde_cliente": {"mes": 2, "fraccion": 1.0}})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Cliente principal del 65 % que se pierde en el mes 2 con cuota del 28 % (DSCR justo), cobro a 75 días, 20 % cedido y caja de 0,2 meses; hoy todo se ve pagable.",
                   fenomenos=["concentración alta", "pérdida del cliente principal", "DSCR justo", "DSO largo", "factoring"],
                   senales_esperadas=["T9"], gemelo=None)
