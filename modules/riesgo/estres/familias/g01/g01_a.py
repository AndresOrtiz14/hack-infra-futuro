import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G01", "a")

TODAS = ["DEC", "KYC", "ERP", "PK", "FA", "CR", "BA"]
INFO = {"nota": "una fuente de las siete falta; se califica con lo que hay y se avisa cuál falta"}


def sin_alcance(fuente):
    return [f for f in TODAS if f != fuente]


# 1: sin ERP, escondido por alcance (almacén chico)
r = base.copiar_base("B01", "G01", "a", 1, "sin-erp-alcance")
base.escribir_meta(r, complejidad="baja", descripcion="B01 con el ERP fuera del alcance consentido.",
                   defectos=[{"tipo": "fuente_escondida", "fuente": "ERP", "campo": "alcance",
                              "detalle": "el ERP no está en el alcance del consentimiento"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO}, alcance=sin_alcance("ERP"))

# 2: sin Payku, borrada (panadería)
r = base.copiar_base("B03", "G01", "a", 2, "sin-payku-borrada")
base.borrar_fuente(r["carpeta"], "PK")
base.escribir_meta(r, complejidad="baja", descripcion="B03 sin la fuente Payku (archivo borrado, queda fallida sin_fixture).",
                   defectos=[{"tipo": "fuente_ausente", "fuente": "PK", "campo": None,
                              "detalle": "borrar_fuente: Payku fallida sin_fixture"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO})

# 3: sin banco, escondido por alcance (ferretería chica)
r = base.copiar_base("B04", "G01", "a", 3, "sin-banco-alcance")
base.escribir_meta(r, complejidad="baja", descripcion="B04 con el banco fuera del alcance consentido.",
                   defectos=[{"tipo": "fuente_escondida", "fuente": "BA", "campo": "alcance",
                              "detalle": "el banco no está en el alcance del consentimiento"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO}, alcance=sin_alcance("BA"))

# 4: sin Croma, borrada (restaurante)
r = base.copiar_base("B06", "G01", "a", 4, "sin-croma-borrada")
base.borrar_fuente(r["carpeta"], "CR")
base.escribir_meta(r, complejidad="baja", descripcion="B06 sin la fuente Croma (archivo borrado).",
                   defectos=[{"tipo": "fuente_ausente", "fuente": "CR", "campo": None,
                              "detalle": "borrar_fuente: Croma fallida sin_fixture"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO})

# 5: sin Fuente Abierta (FA), escondida por alcance (servicios TI chica)
r = base.copiar_base("B07", "G01", "a", 5, "sin-fa-alcance")
base.escribir_meta(r, complejidad="baja", descripcion="B07 con FA fuera del alcance consentido.",
                   defectos=[{"tipo": "fuente_escondida", "fuente": "FA", "campo": "alcance",
                              "detalle": "FA no está en el alcance del consentimiento"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO}, alcance=sin_alcance("FA"))
