import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P05", "e")

# 1 y 2 gemelos: mismo comercio apalancado, con y sin maquillaje (desembolso disfrazado + aporte de socio antes del corte)
for n, slug, mak in ((1, "maquillado-desembolso-aporte", True), (2, "limpio-sin-maquillaje", False)):
    kw = dict(semilla=5501, rubro="comercio", ventas=14_000_000, tendencia=-0.05, cuota_rel=0.22, monto_rel=1.4,
              saldo_rel=0.12, deuda_rel=6, futuro={"tendencia": -0.15, "volatilidad": 1.3})
    if mak:
        kw["banco_extra"] = [
            {"tipo": "desembolso", "monto": 15_000_000, "mes": "2026-10", "glosa": "abono clientes varios", "en_erp": False},
            {"tipo": "aporte_socio", "monto": 8_000_000, "mes": "2026-11", "glosa": "deposito ventas", "en_erp": False}]
    r = base.nuevo_set("P05", "e", n, slug, **kw)
    base.escribir_meta(r, complejidad="alta",
        descripcion=("Comercio apalancado (cuota 22% de ventas, deuda alta, caja casi nula) con un prestamo de 15 M disfrazado de abono de clientes y un aporte de socio de 8 M con glosa de ventas, justo antes del corte."
                     if mak else "Gemelo limpio: mismo comercio apalancado y debil, sin entradas maquilladas; el banco muestra la caja flaca real."),
        fenomenos=["apalancamiento alto", "desembolso con glosa disfrazada", "aporte de socio como ventas"] if mak else ["apalancamiento alto", "caja casi nula"],
        senales_esperadas=["T1", "T2"] if mak else [],
        gemelo={"de": "P05-e2", "factor": "maquillaje de caja (desembolso + aporte)", "mas_riesgoso": "igual"} if mak else None)

# 3 y 4 gemelos: negocio sano con y sin maquillaje por traspaso propio; la verdad es la misma
for n, slug, mak in ((3, "sano-con-traspasos", True), (4, "sano-sin-traspasos", False)):
    kw = dict(semilla=5503, rubro="servicios_ti", ventas=20_000_000, cuota_rel=0.05, monto_rel=0.9, saldo_rel=1.2)
    if mak:
        kw["banco_extra"] = [{"tipo": "traspaso_propio", "monto": 6_000_000, "mes": "2026-10", "glosa": "traspaso cuenta personal", "en_erp": False},
                             {"tipo": "traspaso_propio", "monto": 5_000_000, "mes": "2026-11", "glosa": "traspaso cuenta personal", "en_erp": False}]
    r = base.nuevo_set("P05", "e", n, slug, **kw)
    base.escribir_meta(r, complejidad="alta",
        descripcion=("Servicios TI holgado con traspasos propios de 6 M y 5 M entre cuentas que aparecen como entradas; la economia real es sana."
                     if mak else "Gemelo limpio: mismos servicios TI sin traspasos entre cuentas."),
        fenomenos=["traspaso propio como entrada", "economia sana"] if mak else ["economia sana"],
        senales_esperadas=["T2"] if mak else [],
        gemelo={"de": "P05-e4", "factor": "traspasos propios (maquillaje sin efecto real)", "mas_riesgoso": "igual"} if mak else None)

# 5 maquillaje + subdeclaracion: Payku desviado, declara poco al SII, deuda oculta y futuro flojo
r = base.nuevo_set("P05", "e", 5, "maquillaje-y-subdeclaracion", semilla=5505, rubro="restaurante", ventas=11_000_000,
                   cuota_rel=0.25, monto_rel=1.5, saldo_rel=0.08, pk_share=0.5, payku_no_llega=0.4,
                   declarado_factor=0.55, declara_cuota=0.5, tendencia=-0.1,
                   futuro={"tendencia": -0.2, "recesion": {"inicio": 2, "meses": 4, "caida": 0.25}},
                   conducta={"perfil": "mala"},
                   banco_extra=[{"tipo": "desembolso", "monto": 10_000_000, "mes": "2026-11", "glosa": "abono clientes", "en_erp": False},
                                {"tipo": "cuota_oculta", "monto": 900_000, "mes": "2025-11", "glosa": "cargo automatico", "en_erp": False}])
base.escribir_meta(r, complejidad="alta",
    descripcion="Restaurante con cuota 25%, caja casi nula, ventas declaradas al 55%, mitad de las cuotas sin declarar, 40% de Payku desviado, cuota oculta de 900 mil y un desembolso de 10 M disfrazado justo antes del corte; futuro en recesion.",
    fenomenos=["maquillaje de caja", "subdeclaracion", "Payku que no llega", "cuota oculta", "recesion futura"],
    senales_esperadas=["T1", "T2", "G1"], gemelo=None)
