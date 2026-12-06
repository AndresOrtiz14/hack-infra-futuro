import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P05", "c")

# 1 y 2 gemelos: aporte de socio de 25 M en nov-2026 que se devuelve en el futuro (mes 2) vs sin aporte ni devolucion
for n, slug, aporte in ((1, "aporte-socio-devuelto", True), (2, "sin-aporte-socio", False)):
    kw = dict(semilla=5201, rubro="comercio", ventas=10_000_000, cuota_rel=0.05, monto_rel=0.9, saldo_rel=0.5, ruido=0.08)
    if aporte:
        kw["banco_extra"] = [{"tipo": "aporte_socio", "monto": 25_000_000, "mes": "2026-11", "glosa": "transferencia socio", "en_erp": False}]
        kw["futuro"] = {"eventos": [{"mes": 2, "monto": -25_000_000}]}
    r = base.nuevo_set("P05", "c", n, slug, **kw)
    base.escribir_meta(r, complejidad="media",
                       descripcion=("Comercio con cuota de 5% y caja justa; en nov-2026 entran 25 M de aporte de socio al banco que el socio retira en el mes 2 del futuro."
                                    if aporte else "Gemelo de c1 sin aporte ni devolucion: misma economia, caja chica sin colchon prestado."),
                       fenomenos=["aporte de socio", "devolucion futura del aporte", "saldo inflado"] if aporte else ["caja chica sin maquillaje"],
                       senales_esperadas=["capacidad_sin_verificar"] if aporte else [],
                       gemelo={"de": "P05-c2", "factor": "aporte de socio devuelto", "mas_riesgoso": "P05-c1"} if aporte else None)

# 3 saldo inflado justo antes del corte (traspaso propio) con operacion floja, devuelto despues
r = base.nuevo_set("P05", "c", 3, "saldo-inflado-corte", semilla=5203, rubro="restaurante", ventas=8_000_000,
                   cuota_rel=0.22, monto_rel=1.4, saldo_rel=0.2, tendencia=-0.1, futuro={"tendencia": -0.15,
                   "eventos": [{"mes": 1, "monto": -12_000_000}]},
                   banco_extra=[{"tipo": "traspaso_propio", "monto": 12_000_000, "mes": "2026-11", "glosa": "traspaso cuenta", "en_erp": False}])
base.escribir_meta(r, complejidad="media", descripcion="Restaurante en caida con cuota de 22%; un traspaso de 12 M entra en nov-2026 y se va el mes 1 del futuro.",
                   fenomenos=["saldo inflado antes del corte", "traspaso que se devuelve", "ventas en caida", "cuota alta"],
                   senales_esperadas=["ventas_en_caida", "capacidad_sin_verificar"], gemelo=None)

# 4 aporte de socio devuelto pero negocio holgado: maquillaje inofensivo
r = base.nuevo_set("P05", "c", 4, "aporte-devuelto-holgado", semilla=5204, rubro="servicios_ti", ventas=20_000_000,
                   cuota_rel=0.04, monto_rel=0.8, saldo_rel=1.5,
                   banco_extra=[{"tipo": "aporte_socio", "monto": 8_000_000, "mes": "2026-11", "glosa": "aporte socio", "en_erp": False}],
                   futuro={"eventos": [{"mes": 3, "monto": -8_000_000}]})
base.escribir_meta(r, complejidad="media", descripcion="Servicios TI holgado, cuota baja y mucha caja; un aporte de 8 M se devuelve en el mes 3 sin afectar el pago.",
                   fenomenos=["aporte de socio", "devolucion futura", "maquillaje inofensivo"], senales_esperadas=[], gemelo=None)

# 5 aporte devuelto con recesion futura y deuda alta
r = base.nuevo_set("P05", "c", 5, "aporte-devuelto-recesion", semilla=5205, rubro="construccion", ventas=30_000_000,
                   cuota_rel=0.18, monto_rel=1.2, saldo_rel=0.25, ruido=0.12,
                   banco_extra=[{"tipo": "aporte_socio", "monto": 40_000_000, "mes": "2026-10", "glosa": "aporte socio", "en_erp": False}],
                   futuro={"recesion": {"inicio": 3, "meses": 5, "caida": 0.3}, "eventos": [{"mes": 4, "monto": -40_000_000}]})
base.escribir_meta(r, complejidad="media", descripcion="Constructora con cuota de 18% y caja justa; aporte de 40 M en oct-2026 que se devuelve en el mes 4, en plena recesion.",
                   fenomenos=["aporte de socio", "devolucion futura", "recesion", "caja justa"],
                   senales_esperadas=["capacidad_sin_verificar"], gemelo=None)
