import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G01", "e")

TODAS = ["DEC", "KYC", "ERP", "PK", "FA", "CR", "BA"]


def sin(*fuentes):
    return [f for f in TODAS if f not in fuentes]


# 1: sin ERP, pero el banco muestra una cuota oculta (deuda que el ERP habría anotado)
ref = base.nueva_referencia("G01", "e", 6, "ref-deuda-banco", rubro="comercio", ventas=14_000_000, cuota=0,
                            declara_cuota=0.0, monto_rel=1.0,
                            banco_extra=[{"tipo": "cuota_oculta", "monto": 1_300_000, "mes": "2026-01",
                                          "glosa": "cuota prestamo", "en_erp": True, "concepto_erp": "pago leasing"}])
r = base.copiar_referencia(ref, 1, "sin-erp-banco-con-deuda")
base.escribir_meta(r, complejidad="alta",
    descripcion="Cuota mensual oculta visible solo en el banco (y en el ERP); el ERP queda fuera del alcance, la DEC no declara cuota.",
    defectos=[{"tipo": "fuente_escondida", "fuente": "ERP", "campo": "alcance", "detalle": "ERP fuera del alcance"},
              {"tipo": "valor_implausible", "fuente": "DEC", "campo": "cuotas_vigentes_mes",
               "detalle": "DEC sin cuota vigente mientras el banco cobra una cuota mensual"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "sin ERP el modelo ve la deuda solo por banco; debe avisar que falta el ERP y no dar tranquilidad por una cuota declarada en cero"},
    alcance=sin("ERP"))

# 2: sin Payku, con T1 activo (parte de los depósitos de Payku va a otra cuenta)
ref = base.nueva_referencia("G01", "e", 7, "ref-payku-desvio", rubro="restaurante", ventas=18_000_000,
                            pk_share=0.6, payku_no_llega=0.4, cuota_rel=0.03, monto_rel=1.0)
r = base.copiar_referencia(ref, 2, "sin-payku-t1-activo")
base.escribir_meta(r, complejidad="alta",
    descripcion="El 40 % de los depósitos de Payku se desvía a otra cuenta (T1 activo) y Payku se esconde del alcance.",
    defectos=[{"tipo": "fuente_escondida", "fuente": "PK", "campo": "alcance", "detalle": "Payku fuera del alcance"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "sin Payku no se puede cruzar con el banco; debe avisar que falta la fuente que activaría la alerta de desvío"},
    alcance=sin("PK"))

# 3: sin banco ni ERP (borrados por vías distintas)
r = base.copiar_base("B05", "G01", "e", 3, "sin-banco-ni-erp")
base.borrar_fuente(r["carpeta"], "BA")
base.borrar_fuente(r["carpeta"], "ERP")
base.escribir_meta(r, complejidad="alta",
    descripcion="Ferretería grande sin banco y sin ERP (ambos borrados): quedan DEC, KYC, PK, FA y CR.",
    defectos=[{"tipo": "fuente_ausente", "fuente": "BA", "campo": None, "detalle": "banco borrado"},
              {"tipo": "fuente_ausente", "fuente": "ERP", "campo": None, "detalle": "ERP borrado"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin las dos fuentes que miden caja y costos no hay cómo estimar capacidad de pago; no calificar o calificar con alerta máxima"})

# 4: sin monto en la DEC y sin ERP (escondido por alcance)
r = base.copiar_base("B09", "G01", "e", 4, "sin-monto-ni-erp")
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].pop("monto_solicitado", None) and None)
base.escribir_meta(r, complejidad="alta",
    descripcion="Constructora con la DEC sin monto solicitado y el ERP fuera del alcance.",
    defectos=[{"tipo": "sin_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "DEC sin monto_solicitado"},
              {"tipo": "fuente_escondida", "fuente": "ERP", "campo": "alcance", "detalle": "ERP fuera del alcance"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "sin monto no hay DSCR y sin ERP no hay caja ni cuentas por cobrar; debe listar ambos faltantes"},
    alcance=sin("ERP"))

# 5: sin Croma, con un socio jurídico sancionado
ref = base.nueva_referencia("G01", "e", 8, "ref-socio-sancionado", rubro="servicios_ti", ventas=9_000_000,
                            socio_sancionado=True, monto_rel=1.0)
r = base.copiar_referencia(ref, 5, "sin-croma-socio-sancionado")
base.borrar_fuente(r["carpeta"], "CR")
base.escribir_meta(r, complejidad="alta",
    descripcion="Servicios TI con un socio jurídico sancionado por la CMF y la fuente Croma borrada.",
    defectos=[{"tipo": "fuente_ausente", "fuente": "CR", "campo": None, "detalle": "borrar_fuente: Croma fallida sin_fixture"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "la sanción sale de FA, pero falta Croma (sentencias): avisar que falta esa fuente y mantener el disparador de sanción"})
