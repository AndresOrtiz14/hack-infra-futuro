import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P03", "b")

# 1 devolución grande a un cliente, negocio sano
r = base.nuevo_set("P03", "b", 1, "devolucion-cliente-sana", semilla=3201, rubro="comercio",
                   ventas=10_000_000, cuota_rel=0.07, monto_rel=1.1, saldo_rel=1.0,
                   eventos=[{"mes": "2026-08", "monto": -8_000_000, "glosa": "devolucion cliente pedido anulado",
                             "fuentes": ["ERP", "BA"], "factura": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Comercio sano que devolvió 8 millones a un cliente en agosto; el flujo de ese mes se hunde pero la economía es sólida.",
                   fenomenos=["devolución grande puntual"], senales_esperadas=[], gemelo=None)

# 2 y 3 gemelos: ingreso único sin factura vs con factura
for n, slug, fac in ((2, "venta-activo-sin-factura", False), (3, "venta-activo-con-factura", True)):
    r = base.nuevo_set("P03", "b", n, slug, semilla=3202, rubro="servicios_ti",
                       ventas=8_000_000, cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.6,
                       eventos=[{"mes": "2026-09", "monto": 12_000_000, "glosa": "venta equipo usado",
                                 "fuentes": ["ERP", "BA"], "factura": fac}])
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Servicios TI con un ingreso único de 12 millones por venta de un equipo, {'con' if fac else 'sin'} factura; la economía recurrente es la misma en ambos.",
                       fenomenos=["ingreso único " + ("facturado" if fac else "sin factura")],
                       senales_esperadas=[],
                       gemelo=None if n == 2 else {"de": "P03-b2", "factor": "el evento tiene factura", "mas_riesgoso": "igual"})

# 4 devolución grande en pyme ajustada, con futuro flojo
r = base.nuevo_set("P03", "b", 4, "devolucion-pyme-ajustada", semilla=3204, rubro="restaurante", tendencia=-0.15,
                   ventas=6_000_000, cuota_rel=0.22, monto_rel=1.3, saldo_rel=0.25,
                   futuro={"tendencia": -0.2},
                   eventos=[{"mes": "2026-10", "monto": -5_000_000, "glosa": "devolucion anticipo evento cancelado",
                             "fuentes": ["ERP", "BA"], "factura": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Restaurante con cuota pesada, caja corta y ventas en baja que además devolvió un anticipo de 5 millones; la devolución agrava un flujo ya frágil.",
                   fenomenos=["devolución grande", "caja corta", "ventas en caída"], senales_esperadas=["ventas_en_caida"], gemelo=None)

# 5 devolución recibida (reembolso) que infla un mes, negocio normal
r = base.nuevo_set("P03", "b", 5, "reembolso-proveedor", semilla=3205, rubro="almacen",
                   ventas=7_500_000, cuota_rel=0.09, monto_rel=1.1, saldo_rel=0.8,
                   eventos=[{"mes": "2026-07", "monto": 6_000_000, "glosa": "reembolso proveedor por mercaderia defectuosa",
                             "fuentes": ["ERP", "BA"], "factura": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Almacén normal que recibió un reembolso único de 6 millones de un proveedor; el mes con el reembolso no es representativo.",
                   fenomenos=["reembolso único recibido"], senales_esperadas=[], gemelo=None)
