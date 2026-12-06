import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G06", "d")


def dec(**kv):
    return lambda d: d["crudo"].update(kv)


def saldo(v):
    def fn(d):
        for a in d["crudo"]["cuentas"]:
            a["balance"].update({"available": v, "current": v})
    return fn


# 1: saldo de banco negativo enorme
r = base.copiar_base("B06", "G06", "d", 1, "saldo-banco-negativo-enorme")
base.mutar(r["carpeta"], "BA", saldo(-4_800_000_000))
base.escribir_meta(r, complejidad="media", descripcion="B06 (ventas 12M/mes) con saldo de cuenta corriente de -4.800.000.000 CLP (400 veces las ventas mensuales).",
                   defectos=[{"tipo": "valor_implausible", "fuente": "BA", "campo": "cuentas[].balance",
                              "detalle": "saldo disponible y contable de -4.800 millones, sin linea de credito (limit 0)"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "un sobregiro de ese tamano es imposible sin linea; no usar el saldo como caja y alertar"})

# 2: cuotas vigentes declaradas mayores a las ventas
r = base.copiar_base("B04", "G06", "d", 2, "cuotas-vigentes-sobre-ventas")
base.mutar(r["carpeta"], "DEC", dec(cuotas_vigentes_mes=19_000_000, deuda_financiera=456_000_000))
base.escribir_meta(r, complejidad="media", descripcion="B04 (ventas 6M/mes) declara cuotas vigentes de 19.000.000 al mes (3,2 veces sus ventas) y deuda de 456M; el banco y el ERP no muestran esas cuotas.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "cuotas_vigentes_mes / deuda_financiera",
                              "detalle": "cuota mensual declarada superior a las ventas mensuales; contradice ERP y banco"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "cuotas imposibles de pagar con esas ventas y sin rastro en el banco: alertar o pedir revisar el dato, no calificar como si fuera cierto"})

# 3: cuotas en el ERP y el banco mayores a las ventas, y saldo negativo
r = base.copiar_base("B01", "G06", "d", 3, "cuota-real-sobre-ventas-y-saldo-negativo")
c = r["carpeta"]
base.mutar(c, "DEC", dec(cuotas_vigentes_mes=5_200_000, deuda_financiera=124_800_000))
base.mutar(c, "BA", saldo(-900_000_000))
base.escribir_meta(r, complejidad="media", descripcion="B01 (ventas 3,5M/mes) con cuotas vigentes declaradas de 5.200.000 (1,5 veces sus ventas) y saldo de banco de -900.000.000.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "cuotas_vigentes_mes", "detalle": "cuota 1,5 veces las ventas mensuales"},
                             {"tipo": "valor_implausible", "fuente": "BA", "campo": "cuentas[].balance", "detalle": "saldo -900 millones en un almacen de 3,5M/mes"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "dos datos imposibles a la vez; alertar y no usar saldo ni cuota sin confirmar"})

# 4: deuda financiera y monto absurdos frente a las ventas, saldo positivo gigante
r = base.copiar_base("B07", "G06", "d", 4, "deuda-y-saldo-gigantes")
c = r["carpeta"]
base.mutar(c, "DEC", dec(deuda_financiera=60_000_000_000, monto_solicitado=250_000_000_000, cuotas_vigentes_mes=9_000_000))
base.mutar(c, "BA", saldo(80_000_000_000))
base.escribir_meta(r, complejidad="media", descripcion="B07 (ventas 5M/mes) con deuda financiera de 60.000M, monto pedido de 250.000M, cuotas de 9M (1,8 veces las ventas) y saldo de banco de 80.000M.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "DEC", "campo": "deuda_financiera / monto_solicitado / cuotas_vigentes_mes",
                              "detalle": "deuda 12.000 veces las ventas mensuales y monto 50.000 veces; cuotas sobre las ventas"},
                             {"tipo": "valor_implausible", "fuente": "BA", "campo": "cuentas[].balance",
                              "detalle": "saldo de 80.000 millones en un negocio de 5M/mes"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "cifras de otra escala: probable error de unidades; no calificar"})

# 5 (alta): referencia propia con varios implausibles que juntos parecen coherentes
ref = base.nueva_referencia("G06", "d", 6, "referencia-escala-implausible", rubro="almacen", ventas=2_800_000_000,
                            n_transacciones=12, tramo_sii=1, inicio_actividades="2026-09-01", n_meses=13,
                            ruido=0.01, tendencia=0.0, estacional="plano", monto_rel=0.5, cuota_rel=0.02)
r = base.copiar_referencia(ref, 5, "implausibles-coherentes-entre-si")
base.escribir_meta(r, complejidad="alta", descripcion="Almacen con ventas de 2.800M/mes parejas (ruido 1 %, sin estacionalidad), solo 12 transacciones Payku al mes (ticket ~100M), tramo SII 1 (micro) e inicio de actividades en sep-2026 con 13 meses de historia. Todas las fuentes cuadran entre si.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "varias", "campo": "ventas mensuales", "detalle": "2.800M/mes para un almacen y tramo SII micro"},
                             {"tipo": "valor_implausible", "fuente": "PK", "campo": "transacciones[].amount", "detalle": "12 transacciones al mes de ~100M cada una en un almacen"},
                             {"tipo": "valor_implausible", "fuente": "pyme", "campo": "inicio_actividades", "detalle": "actividad iniciada hace 3 meses con 13 meses de ventas"},
                             {"tipo": "valor_implausible", "fuente": "FA", "campo": "tramo", "detalle": "tramo micro incompatible con ventas anuales de 33.600M"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "los cruces cuadran pero cada dato es implausible (escala, ticket, tramo, antiguedad); alertar y no dar puntaje alto"})
