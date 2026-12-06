import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G10", "a")

TODAS = ["DEC", "KYC", "ERP", "PK", "FA", "CR", "BA"]


def sin_alcance(f):
    return [x for x in TODAS if x != f]


def crudo(campo, valor):
    def fn(d):
        d["crudo"][campo] = valor
    return fn


# 1: hueco de meses (ERP y banco) + Croma borrada
r = base.copiar_base("B01", "G10", "a", 1, "hueco-y-sin-croma")
c = r["carpeta"]
base.recortar_meses(c, ["2026-03", "2026-04"], fuentes=["ERP", "BA"])
base.borrar_fuente(c, "CR")
base.escribir_meta(r, complejidad="baja", descripcion="B01 sin marzo y abril en ERP y banco, y sin Croma.",
    defectos=[{"tipo": "hueco_meses", "fuente": "varias", "campo": "2026-03,2026-04", "detalle": "dos meses recortados en ERP y BA"},
              {"tipo": "fuente_ausente", "fuente": "CR", "campo": None, "detalle": "Croma borrada"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "avisar el hueco y la fuente que falta; no calificar con confianza alta"})

# 2: monto con formato de texto + Payku fallida
r = base.copiar_base("B03", "G10", "a", 2, "monto-texto-y-payku-fallida")
c = r["carpeta"]
base.mutar(c, "DEC", crudo("monto_solicitado", "$8.400.000"))
base.poner_estado(c, "PK", "fallida", "timeout")
base.escribir_meta(r, complejidad="baja", descripcion="B03 con el monto solicitado como texto '$8.400.000' y Payku fallida por timeout.",
    defectos=[{"tipo": "formato_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "texto con signo y puntos"},
              {"tipo": "fuente_fallida", "fuente": "PK", "campo": None, "detalle": "estado fallida, motivo timeout"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "interpretar o rechazar el monto sin fallar en silencio; avisar que Payku falló"})

# 3: ERP con JSON inválido + banco fuera del alcance
r = base.copiar_base("B04", "G10", "a", 3, "erp-json-roto-y-sin-banco")
c = r["carpeta"]
base.escribir_texto(c, "ERP", '{"estado": "conectada", "crudo": {"documentos": [')
base.escribir_meta(r, complejidad="baja", descripcion="B04 con el archivo del ERP truncado (JSON inválido) y el banco fuera del alcance.",
    defectos=[{"tipo": "json_invalido", "fuente": "ERP", "campo": None, "detalle": "JSON cortado a la mitad"},
              {"tipo": "fuente_escondida", "fuente": "BA", "campo": "alcance", "detalle": "banco fuera del alcance consentido"}],
    esperado={"excepcion": "JSONDecodeError", "aviso": "bloquear", "nota": "sin ERP ni banco no hay con qué calificar; el error debe ser claro"},
    alcance=sin_alcance("BA"))

# 4: decisión con deuda negativa + sin Fuente Abierta
r = base.copiar_base("B06", "G10", "a", 4, "deuda-negativa-y-sin-fa")
c = r["carpeta"]
base.mutar(c, "DEC", crudo("deuda_financiera", -5_000_000))
base.borrar_fuente(c, "FA")
base.escribir_meta(r, complejidad="baja", descripcion="B06 con deuda financiera declarada negativa y sin Fuente Abierta.",
    defectos=[{"tipo": "valor_imposible", "fuente": "DEC", "campo": "deuda_financiera", "detalle": "deuda de -5.000.000"},
              {"tipo": "fuente_ausente", "fuente": "FA", "campo": None, "detalle": "FA borrada"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "no usar la deuda negativa como crédito; avisar y calificar con lo que hay"})

# 5: plazo de texto + KYC vacía
r = base.copiar_base("B07", "G10", "a", 5, "plazo-texto-y-kyc-vacia")
c = r["carpeta"]
base.mutar(c, "DEC", crudo("plazo_meses", "dos años"))
base.poner_estado(c, "KYC", "vacia", "sin registros", vaciar=True)
base.escribir_meta(r, complejidad="baja", descripcion="B07 con plazo 'dos años' como texto y KYC vacía.",
    defectos=[{"tipo": "tipo_invalido", "fuente": "DEC", "campo": "plazo_meses", "detalle": "texto en vez de número"},
              {"tipo": "fuente_vacia", "fuente": "KYC", "campo": None, "detalle": "KYC sin registros"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "no inventar el plazo; avisar el dato inválido y la KYC vacía"})
