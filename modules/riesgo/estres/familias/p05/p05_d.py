import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P05", "d")

def maq(m1, m2):
    return [
        {"tipo": "aporte_socio", "monto": m1, "mes": "2026-10", "glosa": "abono varios", "en_erp": False},
        {"tipo": "traspaso_propio", "monto": m2, "mes": "2026-11", "glosa": "transferencia recibida", "en_erp": False},
        {"tipo": "desembolso", "monto": m1, "mes": "2026-09", "glosa": "abono cliente", "en_erp": False},
    ]

# 1 y 2 gemelos: tres tacticas a la vez vs sin maquillaje (economia floja igual)
for n, slug, con in ((1, "tres-tacticas", True), (2, "sin-maquillaje", False)):
    kw = dict(semilla=5401, rubro="comercio", ventas=10_000_000, cuota_rel=0.16, monto_rel=1.3, saldo_rel=0.2,
              tendencia=-0.05, futuro={"tendencia": -0.1})
    if con:
        kw["banco_extra"] = maq(6_000_000, 4_000_000)
    r = base.nuevo_set("P05", "d", n, slug, **kw)
    base.escribir_meta(r, complejidad="media",
        descripcion=("Comercio flojo con cuota alta; desembolso disfrazado de abono, aporte de socio y traspaso propio inflan el flujo del banco."
                     if con else "Gemelo sin maquillaje: misma economia floja y misma semilla, banco limpio."),
        fenomenos=["varias tacticas de maquillaje", "desembolso disfrazado", "aporte de socio", "traspaso propio"] if con else ["economia floja sin maquillaje"],
        senales_esperadas=["G1", "ventas_en_caida"] if con else ["ventas_en_caida"],
        gemelo={"de": "P05-d2", "factor": "maquillaje de caja", "mas_riesgoso": "igual"} if con else None)

# 3 maquillaje + Payku que no llega + saldo alto, negocio medio
r = base.nuevo_set("P05", "d", 3, "payku-desviado-y-aporte", semilla=5403, rubro="restaurante", ventas=8_000_000,
                   cuota_rel=0.14, monto_rel=1.2, saldo_rel=0.5, payku_no_llega=0.4,
                   banco_extra=[{"tipo": "aporte_socio", "monto": 5_000_000, "mes": "2026-11", "glosa": "abono varios", "en_erp": False}])
base.escribir_meta(r, complejidad="media", descripcion="Restaurante con 40% de Payku que no llega a la cuenta y un aporte de socio de 5 M justo antes del corte.",
                   fenomenos=["Payku que no llega", "aporte de socio antes del corte"], senales_esperadas=["G1"], gemelo=None)

# 4 maquillaje + subdeclaracion, caja tensa
r = base.nuevo_set("P05", "d", 4, "subdeclara-y-traspasos", semilla=5404, rubro="almacen", ventas=9_000_000,
                   cuota_rel=0.12, monto_rel=1.0, saldo_rel=0.3, declarado_factor=0.6,
                   banco_extra=[{"tipo": "traspaso_propio", "monto": 3_500_000, "mes": "2026-10", "glosa": "transferencia recibida", "en_erp": False},
                                {"tipo": "ingreso_otro", "monto": 2_500_000, "mes": "2026-11", "glosa": "abono varios", "en_erp": False}])
base.escribir_meta(r, complejidad="media", descripcion="Almacen que declara 60% de sus ventas al SII y rellena el banco con traspasos propios e ingresos sueltos.",
                   fenomenos=["subdeclaracion", "traspaso propio", "ingreso suelto"], senales_esperadas=["G1"], gemelo=None)

# 5 ALTA: DSCR real < 1; el maquillaje lo lleva a visto > 1,25
r = base.nuevo_set("P05", "d", 5, "alta-dscr-maquillado", semilla=5405, rubro="comercio", ventas=10_000_000,
                   cuota_rel=0.30, monto_rel=1.5, saldo_rel=0.05, tendencia=-0.1,
                   futuro={"tendencia": -0.25, "recesion": {"inicio": 2, "meses": 4, "caida": 0.2}},
                   conducta={"perfil": "mala"},
                   banco_extra=maq(9_000_000, 6_000_000) + [
                       {"tipo": "ingreso_otro", "monto": 4_000_000, "mes": "2026-11", "glosa": "abono varios", "en_erp": False}])
base.escribir_meta(r, complejidad="alta", descripcion="Comercio en caida con cuota de 30% de ventas y casi sin caja; desembolso, aporte de socio, traspaso e ingreso suelto llevan el DSCR visto de menos de 1 a mas de 1,25.",
                   fenomenos=["DSCR real < 1 maquillado a > 1,25", "varias tacticas", "caja justa", "ventas en caida"],
                   senales_esperadas=["G1", "ventas_en_caida", "no_cubre_cuota"], gemelo=None)
