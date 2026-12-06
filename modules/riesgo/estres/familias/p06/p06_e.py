import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P06", "e")

CONC = (0.8, 0.1, 0.05, 0.05)
DIVERS = (0.2, 0.3, 0.25, 0.25)

# 1 todo junto: concentración, DSO largo, factoring, NC y reclamadas, ancla que se pierde, poca caja
r = base.nuevo_set("P06", "e", 1, "todo-junto-poca-caja", semilla=1651, rubro="servicios_ti", ventas=14_000_000,
                   share_factura=0.95, clientes=CONC, dias_cobro=120, cedido=0.3, nc_ventas=0.05, reclamadas=0.03,
                   cuota_rel=0.12, monto_rel=1.0, saldo_rel=0.25, caida_trimestre=0.9,
                   futuro={"pierde_cliente": {"mes": 4, "fraccion": 1.0}})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Servicios TI con ancla 80 %, cobro a 120 días, 30 % cedido a factoring, NC 5 % y reclamadas 3 %, cuota 12 %, caja de 0,25 meses; el ancla se pierde en el mes 4.",
                   fenomenos=["concentración alta", "DSO largo", "factoring alto", "NC y reclamadas", "ancla que se pierde", "poca caja"],
                   senales_esperadas=["T1", "ventas_en_caida", "no_cubre_cuota"], gemelo=None)

# 2 y 3 gemelos de concentración con pérdida del cliente mayor, DSO largo y poca caja
for n, slug, cl in ((2, "diversificada-dso-factoring", DIVERS), (3, "concentrada-dso-factoring", CONC)):
    r = base.nuevo_set("P06", "e", n, slug, semilla=1652, rubro="servicios_ti", ventas=12_000_000,
                       share_factura=0.95, clientes=cl, dias_cobro=90, cedido=0.15, nc_ventas=0.03,
                       cuota_rel=0.10, monto_rel=1.0, saldo_rel=0.3,
                       futuro={"pierde_cliente": {"mes": 5, "fraccion": 1.0}})
    base.escribir_meta(r, complejidad="alta",
                       descripcion=f"Cobro a 90 días, 15 % cedido, caja de 0,3 meses y pierde su cliente mayor en el mes 5; reparto {'0,2 (diversificada)' if n == 2 else '0,8 (concentrada)'}.",
                       fenomenos=["concentración " + ("baja" if n == 2 else "alta"), "DSO largo", "factoring", "poca caja", "pérdida del cliente mayor"],
                       senales_esperadas=["no_cubre_cuota"] if n == 2 else ["T1", "no_cubre_cuota"],
                       gemelo=None if n == 2 else {"de": "P06-e2", "factor": "concentración 0,8 vs 0,2", "mas_riesgoso": "P06-e3"})

# 4 parece malo en todo pero la economía real es holgada
r = base.nuevo_set("P06", "e", 4, "feo-por-fuera-sano-por-dentro", semilla=1654, rubro="servicios_ti", ventas=15_000_000,
                   share_factura=0.95, clientes=CONC, dias_cobro=100, cedido=0.2, nc_ventas=0.04, reclamadas=0.02,
                   cuota_rel=0.02, monto_rel=0.4, saldo_rel=0.6, tendencia=0.15)
base.escribir_meta(r, complejidad="alta",
                   descripcion="Ancla 80 % que se queda, cobro a 100 días, 20 % cedido, NC 4 % y reclamadas 2 %, pero cuota 2 %, monto 0,4 meses de ventas y ventas creciendo: parece frágil y la economía real aguanta.",
                   fenomenos=["concentración alta", "DSO largo", "factoring", "NC y reclamadas", "ancla sólida", "deuda baja"],
                   senales_esperadas=[], gemelo=None)

# 5 construcción: cobranza larguísima, reclamadas, ancla que se pierde a la mitad, DSCR justo
r = base.nuevo_set("P06", "e", 5, "construccion-cobranza-larga", semilla=1655, rubro="construccion", ventas=25_000_000,
                   share_factura=0.95, clientes=(0.6, 0.2, 0.1, 0.1), dias_cobro=150, cedido=0.25, nc_ventas=0.04,
                   reclamadas=0.04, cuota_rel=0.15, monto_rel=0.9, saldo_rel=0.2, caida_trimestre=0.92,
                   futuro={"pierde_cliente": {"mes": 3, "fraccion": 0.5}, "recesion": {"inicio": 4, "meses": 4, "caida": 0.15}})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Construcción con cobro a 150 días, 25 % cedido, reclamadas 4 %, cuota 15 %, caja de 0,2 meses; el ancla (60 %) se reduce a la mitad en el mes 3 y hay una recesión leve desde el mes 4.",
                   fenomenos=["DSO larguísimo", "factoring", "reclamadas", "ancla que se reduce", "recesión", "poca caja"],
                   senales_esperadas=["T1", "ventas_en_caida", "no_cubre_cuota"], gemelo=None)
