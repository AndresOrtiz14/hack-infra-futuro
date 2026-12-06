import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P06", "a")

# 1 notas de crédito altas, con cuota pesada y caja corta: las ventas netas reales son menores a lo que parece
r = base.nuevo_set("P06", "a", 1, "notas-de-credito-altas", semilla=6101, rubro="comercio",
                   ventas=9_000_000, nc_ventas=0.14, cuota_rel=0.14, monto_rel=1.2, saldo_rel=0.2,
                   futuro={"tendencia": -0.08})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Comercio donde las notas de crédito son el 14 % de las ventas (devoluciones y rebajas), con cuota alta y caja corta; la venta que queda es menor que la facturada.",
                   fenomenos=["notas de crédito altas", "ventas netas menores a las facturadas"], senales_esperadas=[], gemelo=None)

# 2 facturas reclamadas altas, pero con un cliente ancla sólido y economía sana
r = base.nuevo_set("P06", "a", 2, "reclamadas-altas-ancla-solido", semilla=6102, rubro="servicios_ti",
                   ventas=12_000_000, reclamadas=0.10, clientes=(0.55, 0.2, 0.15, 0.1), dias_cobro=45,
                   cuota_rel=0.05, monto_rel=0.8, saldo_rel=1.2,
                   futuro={"tendencia": 0.03})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Servicios TI con 10 % de facturas reclamadas pero un cliente ancla de 55 % que es sólido, cuota baja y caja holgada; el ruido de cobranza no compromete el pago.",
                   fenomenos=["facturas reclamadas altas", "cliente ancla sólido"], senales_esperadas=["T9"], gemelo=None)

# 3 y 4 gemelos: DSO normal frente a DSO de 120 días; caja justa y cuota media, el cobro lento aprieta la caja real
for n, slug, dias in ((3, "dso-normal", 30), (4, "dso-largo-120-dias", 120)):
    r = base.nuevo_set("P06", "a", n, slug, semilla=6103, rubro="construccion",
                       ventas=15_000_000, dias_cobro=dias, share_factura=0.9,
                       cuota_rel=0.12, monto_rel=1.0, saldo_rel=0.3,
                       futuro={"tendencia": -0.03})
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Constructora con cuota media y caja justa que cobra a {dias} días; la economía es la misma que su gemela y solo cambia el plazo de cobro.",
                       fenomenos=["DSO largo (120 días)" if dias > 30 else "DSO normal"],
                       senales_esperadas=["T9"] if dias > 30 else [],
                       gemelo=None if n == 3 else {"de": "P06-a3", "factor": "días de cobro", "mas_riesgoso": "P06-a4"})

# 5 cesiones a factoring altas: costo de 2 % mensual sobre lo cedido, con DSCR justo
r = base.nuevo_set("P06", "a", 5, "cesiones-altas-factoring", semilla=6105, rubro="ferreteria",
                   ventas=10_000_000, cedido=0.5, dias_cobro=60, share_factura=0.8,
                   cuota_rel=0.12, monto_rel=1.0, saldo_rel=0.2,
                   futuro={"tendencia": -0.05})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Ferretería que cede la mitad de sus ventas a factoring (2 % mensual), con cuota media y caja corta; el costo del factoring se come el margen.",
                   fenomenos=["cesiones altas a factoring", "costo financiero oculto"], senales_esperadas=["T8"], gemelo=None)
