import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P03", "a")

# 1 venta de un activo: infla el mes, la operación es débil (cuota alta)
r = base.nuevo_set("P03", "a", 1, "venta-activo", semilla=3101, rubro="construccion", ventas=8_000_000,
                   cuota_rel=0.16, monto_rel=1.0, saldo_rel=0.4,
                   eventos=[{"mes": "2026-09", "monto": 18_000_000, "glosa": "venta camioneta", "fuentes": ["ERP", "BA"], "factura": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Constructora que vendió una camioneta en septiembre (18 M) con cuota de 16% de ventas y caja justa; la venta no se repite.",
                   fenomenos=["venta de activo única"], senales_esperadas=[], gemelo=None)

# 2 contrato grande único: ventas del mes anómalo, operación sana
r = base.nuevo_set("P03", "a", 2, "contrato-unico", semilla=3102, rubro="servicios_ti", ventas=9_000_000,
                   cuota_rel=0.07, monto_rel=1.0, saldo_rel=1.0,
                   eventos=[{"mes": "2026-07", "monto": 15_000_000, "glosa": "contrato unico municipalidad", "fuentes": ["ERP", "BA"], "factura": True}])
base.escribir_meta(r, complejidad="baja", descripcion="Consultora TI con un contrato municipal único facturado en julio; la operación normal es sana y la cuota baja.",
                   fenomenos=["contrato grande único facturado"], senales_esperadas=[], gemelo=None)

# 3 compra grande de inventario: sale caja pero sirve para vender
r = base.nuevo_set("P03", "a", 3, "compra-inventario", semilla=3103, rubro="comercio", ventas=10_000_000,
                   cuota_rel=0.08, monto_rel=1.0, saldo_rel=1.2,
                   eventos=[{"mes": "2026-06", "monto": -12_000_000, "glosa": "compra inventario temporada", "fuentes": ["ERP", "BA"], "factura": True}])
base.escribir_meta(r, complejidad="baja", descripcion="Comercio que hizo una compra grande de inventario en junio (12 M); caja holgada y cuota moderada.",
                   fenomenos=["egreso único de inventario"], senales_esperadas=[], gemelo=None)

# 4 y 5 gemelos: mismo negocio, impuestos atrasados vs seguro cobrado
for n, slug, ev, desc in (
    (4, "impuestos-atrasados", {"mes": "2026-08", "monto": -9_000_000, "glosa": "pago impuestos atrasados", "fuentes": ["ERP", "BA"], "factura": False},
     "pago de impuestos atrasados por 9 M en agosto"),
    (5, "seguro-cobrado", {"mes": "2026-08", "monto": 9_000_000, "glosa": "indemnizacion seguro", "fuentes": ["ERP", "BA"], "factura": False},
     "cobro de un seguro por 9 M en agosto")):
    r = base.nuevo_set("P03", "a", n, slug, semilla=3104, rubro="restaurante", ventas=7_000_000,
                       cuota_rel=0.10, monto_rel=1.1, saldo_rel=0.6, eventos=[ev])
    base.escribir_meta(r, complejidad="baja", descripcion=f"Restaurante con {desc}; resto igual.",
                       fenomenos=["impuestos atrasados pagados" if n == 4 else "seguro cobrado"], senales_esperadas=[],
                       gemelo=None if n == 4 else {"de": "P03-a4", "factor": "tipo de evento único", "mas_riesgoso": "igual"})
