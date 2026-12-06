import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P06", "b")

CONC = (0.8, 0.1, 0.05, 0.05)
DIVERS = (0.2, 0.3, 0.25, 0.25)

# 1 ancla frágil que se va, caja justa y cuota media
r = base.nuevo_set("P06", "b", 1, "ancla-fragil-se-va", semilla=1601, rubro="servicios_ti", ventas=12_000_000,
                   share_factura=0.9, clientes=CONC, cuota_rel=0.10, monto_rel=1.0, saldo_rel=0.4,
                   futuro={"pierde_cliente": {"mes": 3, "fraccion": 1.0}})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Servicios TI con un cliente ancla del 80 % de la facturación que se pierde en el mes 3; cuota 10 % y caja de 0,4 meses.",
                   fenomenos=["concentración alta", "cliente ancla frágil", "pérdida del cliente principal"],
                   senales_esperadas=["T1"], gemelo=None)

# 2 ancla frágil pero economía holgada
r = base.nuevo_set("P06", "b", 2, "ancla-fragil-holgada", semilla=1602, rubro="servicios_ti", ventas=12_000_000,
                   share_factura=0.9, clientes=CONC, cuota_rel=0.02, monto_rel=0.5, saldo_rel=3.0,
                   futuro={"pierde_cliente": {"mes": 6, "fraccion": 0.5}})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Mismo perfil concentrado, pero con caja de 3 meses, cuota 2 % y pérdida parcial (50 %) tardía: la concentración asusta más de lo que pesa.",
                   fenomenos=["concentración alta", "pérdida parcial del ancla", "caja holgada"],
                   senales_esperadas=[], gemelo=None)

# 3 y 4 gemelos de concentración (misma pérdida del cliente mayor)
for n, slug, cl in ((3, "diversificada-pierde-uno", DIVERS), (4, "concentrada-pierde-uno", CONC)):
    r = base.nuevo_set("P06", "b", n, slug, semilla=1603, rubro="servicios_ti", ventas=10_000_000,
                       share_factura=0.9, clientes=cl, cuota_rel=0.09, monto_rel=1.0, saldo_rel=0.5,
                       futuro={"pierde_cliente": {"mes": 4, "fraccion": 1.0}})
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Pierde su cliente mayor en el mes 4; reparto {'0,2 (diversificada)' if n == 3 else '0,8 (concentrada)'}.",
                       fenomenos=["concentración " + ("baja" if n == 3 else "alta"), "pérdida del cliente mayor"],
                       senales_esperadas=[] if n == 3 else ["T1"],
                       gemelo=None if n == 3 else {"de": "P06-b3", "factor": "concentración 0,8 vs 0,2", "mas_riesgoso": "P06-b4"})

# 5 ancla sólida que no se pierde, concentrada
r = base.nuevo_set("P06", "b", 5, "ancla-solida-no-se-va", semilla=1605, rubro="servicios_ti", ventas=10_000_000,
                   share_factura=0.9, clientes=CONC, cuota_rel=0.05, monto_rel=0.8, saldo_rel=1.5)
base.escribir_meta(r, complejidad="baja",
                   descripcion="Concentración 0,8 con un ancla que se mantiene: el riesgo es solo potencial, la economía real es sana.",
                   fenomenos=["concentración alta", "ancla sólida"],
                   senales_esperadas=[], gemelo=None)
