import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P05", "b")

# 1 y 2 gemelos: cuota oculta solo en el banco (el ERP no la ve) vs sin ella
for n, slug, oculta in ((1, "cuota-solo-banco", True), (2, "sin-cuota-oculta", False)):
    kw = dict(semilla=5101, rubro="comercio", ventas=10_000_000, cuota_rel=0.08, monto_rel=1.2, saldo_rel=0.4)
    if oculta:
        kw["banco_extra"] = [{"tipo": "cuota_oculta", "monto": 1_800_000, "mes": "2025-11", "glosa": "cargo automatico",
                              "en_erp": False}]
    r = base.nuevo_set("P05", "b", n, slug, **kw)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=("Comercio con una cuota de 1,8 M al mes que sale solo del banco; el ERP no la registra y la declarada en DEC no la incluye."
                                    if oculta else "Gemelo limpio: mismo comercio sin cuota oculta; ERP y banco cuentan lo mismo."),
                       fenomenos=["ERP y banco distintos", "cuota oculta solo en banco"] if oculta else ["ERP y banco coinciden"],
                       senales_esperadas=["G1"] if oculta else [],
                       gemelo=None if not oculta else {"de": "P05-b2", "factor": "cuota oculta solo en banco", "mas_riesgoso": "P05-b1"})

# 3 evento solo en el ERP: venta de activo que el banco no ve, negocio sano
r = base.nuevo_set("P05", "b", 3, "evento-solo-erp", semilla=5103, rubro="ferreteria", ventas=12_000_000,
                   cuota_rel=0.06, monto_rel=1.1, saldo_rel=0.8,
                   eventos=[{"mes": "2026-08", "monto": 9_000_000, "glosa": "venta camioneta", "fuentes": ["ERP"], "factura": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Ferreteria sana; el ERP anota un ingreso unico de 9 M (venta de camioneta) que no aparece en el banco.",
                   fenomenos=["ERP y banco distintos", "evento unico solo en ERP"], senales_esperadas=[], gemelo=None)

# 4 evento solo en el ERP tapando una operacion floja con cuota alta y caja justa
r = base.nuevo_set("P05", "b", 4, "evento-erp-caja-justa", semilla=5104, rubro="restaurante", ventas=7_000_000,
                   cuota_rel=0.20, monto_rel=1.5, saldo_rel=0.1, tendencia=-0.1, futuro={"tendencia": -0.2},
                   eventos=[{"mes": "2026-09", "monto": 6_000_000, "glosa": "venta maquinaria", "fuentes": ["ERP"], "factura": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Restaurante en caida con cuota de 20% de ventas y caja justa; el ERP suma un ingreso unico de 6 M que el banco no ve y embellece el flujo.",
                   fenomenos=["ERP y banco distintos", "evento unico solo en ERP", "caja justa", "ventas en caida"],
                   senales_esperadas=["ventas_en_caida"], gemelo=None)

# 5 cuota oculta chica en banco, negocio holgado
r = base.nuevo_set("P05", "b", 5, "cuota-banco-chica", semilla=5105, rubro="servicios_ti", ventas=15_000_000,
                   cuota_rel=0.03, monto_rel=0.8, saldo_rel=1.5,
                   banco_extra=[{"tipo": "cuota_oculta", "monto": 400_000, "mes": "2025-11", "glosa": "cargo automatico", "en_erp": False}])
base.escribir_meta(r, complejidad="baja", descripcion="Servicios TI holgado con una cuota chica (400 mil) solo en el banco; no cambia la historia.",
                   fenomenos=["ERP y banco distintos", "cuota oculta chica"], senales_esperadas=[], gemelo=None)
