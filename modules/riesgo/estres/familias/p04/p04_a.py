import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P04", "a")

# 1 préstamo solo en el banco: cuota oculta que se come la caja
r = base.nuevo_set("P04", "a", 1, "prestamo-solo-en-banco", semilla=4101, rubro="comercio",
                   ventas=9_000_000, cuota_rel=0.05, monto_rel=1.0, saldo_rel=0.3,
                   banco_extra=[{"tipo": "cuota_oculta", "monto": 1_800_000, "mes": "2026-01",
                                 "glosa": "pago cuota prestamo", "en_erp": False}],
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Comercio que declara una cuota chica pero paga 1,8 millones al mes de un préstamo que solo aparece en el banco; caja corta y ventas en baja.",
                   fenomenos=["cuota oculta solo en banco", "apalancamiento real alto"], senales_esperadas=["T1"], gemelo=None)

# 2 y 3 gemelos: sin y con cuota oculta
for n, slug, oculta in ((2, "sin-deuda-oculta", False), (3, "con-deuda-oculta", True)):
    kw = {}
    if oculta:
        kw["banco_extra"] = [{"tipo": "cuota_oculta", "monto": 1_400_000, "mes": "2026-01",
                              "glosa": "pago cuota prestamo", "en_erp": False}]
    r = base.nuevo_set("P04", "a", n, slug, semilla=4102, rubro="servicios_ti",
                       ventas=8_000_000, cuota_rel=0.08, monto_rel=1.1, saldo_rel=0.5, **kw)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Servicios TI con cuota declarada moderada, {'con' if oculta else 'sin'} un préstamo de 1,4 millones mensuales visible solo en el banco; lo demás es idéntico.",
                       fenomenos=["cuota oculta solo en banco" if oculta else "sin deuda oculta"], senales_esperadas=["T1"] if oculta else [],
                       gemelo=None if n == 2 else {"de": "P04-a2", "factor": "deuda oculta", "mas_riesgoso": "P04-a3"})

# 4 préstamo de socio: aporte de caja, sin cuota; negocio sano
r = base.nuevo_set("P04", "a", 4, "prestamo-de-socio", semilla=4104, rubro="almacen",
                   ventas=7_500_000, cuota_rel=0.07, monto_rel=1.1, saldo_rel=0.8,
                   banco_extra=[{"tipo": "aporte_socio", "monto": 5_000_000, "mes": "2026-06",
                                 "glosa": "prestamo socio", "en_erp": True, "concepto_erp": "aporte socio"}])
base.escribir_meta(r, complejidad="baja",
                   descripcion="Almacén sano que recibió 5 millones de un socio como préstamo; la entrada engorda un mes pero no hay cuota y la economía es sólida.",
                   fenomenos=["préstamo de socio"], senales_esperadas=[], gemelo=None)

# 5 factoring y convenio TGR: deuda en otras formas
r = base.nuevo_set("P04", "a", 5, "factoring-y-convenio-tgr", semilla=4105, rubro="construccion",
                   ventas=10_000_000, cuota_rel=0.08, monto_rel=1.2, saldo_rel=0.25,
                   cedido=0.35, tgr_convenio={"total": 24_000_000, "cuota": 1_000_000, "atrasado": True},
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Constructora que cede 35 % de sus ventas a factoring (2 %/mes) y paga un convenio TGR atrasado de 1 millón mensual; ninguna de las dos aparece como deuda financiera.",
                   fenomenos=["factoring", "convenio TGR atrasado"], senales_esperadas=["T1"], gemelo=None)
