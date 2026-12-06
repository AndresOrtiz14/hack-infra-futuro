import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P03", "c")

# 1 y 2 gemelos: pago grande conocido a futuro (impuesto/renovacion) vs sin pago
for n, slug, ev in ((1, "pago-grande-futuro", [{"mes": 4, "monto": -30_000_000}]),
                    (2, "sin-pago-futuro", [])):
    r = base.nuevo_set("P03", "c", n, slug, semilla=3301, rubro="comercio", ventas=12_000_000,
                       gastos_fijos=600_000, cuota_rel=0.05, monto_rel=0.8, saldo_rel=0.6,
                       futuro={"tendencia": 0.0, "eventos": ev})
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Comercio estable, cuota 8%, caja 0,6x ventas; {'debe un pago único de 30 M en el mes 4 (renovación de local) conocido por la pyme pero invisible en sus fuentes' if ev else 'sin pagos únicos a futuro'}.",
                       fenomenos=["pago grande futuro conocido" if ev else "flujo normal sin eventos"],
                       senales_esperadas=[],
                       gemelo=None if ev else {"de": "P03-c1", "factor": "pago único futuro", "mas_riesgoso": "P03-c1"})

# 3 y 4 gemelos: ingreso grande futuro (venta de activo/contrato) rescata caja ajustada vs sin ingreso
for n, slug, ev in ((3, "caja-ajustada-con-ingreso-futuro", [{"mes": 3, "monto": 25_000_000}]),
                    (4, "caja-ajustada-sin-ingreso", [])):
    r = base.nuevo_set("P03", "c", n, slug, semilla=3303, rubro="servicios_ti", ventas=9_000_000,
                       gastos_fijos=900_000, cuota_rel=0.12, monto_rel=1.0, saldo_rel=0.1,
                       futuro={"tendencia": -0.10, "eventos": ev})
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Servicios TI con fijos altos (3,5 M), cuota 20%, caja casi vacía y ventas a la baja; {'cobra 25 M únicos en el mes 3 (venta de un activo) que le dan aire' if ev else 'sin ingreso extraordinario: la caja no alcanza'}.",
                       fenomenos=["ingreso grande futuro" if ev else "caja ajustada sin rescate"],
                       senales_esperadas=["no_cubre_cuota"],
                       gemelo=None if ev else {"de": "P03-c3", "factor": "ingreso único futuro", "mas_riesgoso": "P03-c4"})

# 5 eventos futuros que se compensan: pago y cobro en meses distintos con deuda y volatilidad
r = base.nuevo_set("P03", "c", 5, "eventos-futuros-cruzados", semilla=3305, rubro="construccion",
                   ventas=14_000_000, gastos_fijos=1_000_000, cuota_rel=0.08, monto_rel=1.0, saldo_rel=0.3,
                   dias_cobro=45, futuro={"tendencia": 0.0, "volatilidad": 1.3,
                                          "eventos": [{"mes": 2, "monto": -20_000_000},
                                                      {"mes": 7, "monto": 22_000_000},
                                                      {"mes": 10, "monto": -10_000_000}]})
base.escribir_meta(r, complejidad="media",
                   descripcion="Constructora con cobro a 45 días, cuota 14% y caja baja; pago de 20 M en el mes 2, cobro de 22 M en el mes 7 y otro pago de 10 M en el mes 10: el orden importa más que el neto.",
                   fenomenos=["eventos futuros que se compensan", "orden de los flujos"],
                   senales_esperadas=[], gemelo=None)
