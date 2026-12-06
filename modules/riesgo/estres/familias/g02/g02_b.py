import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G02", "b")

INFO = {"nota": "la fuente responde pero sin datos; se califica con lo que hay y se avisa cuál está vacía"}




# 1: ERP vacía (almacén chico)
r = base.copiar_base("B01", "G02", "b", 1, "erp-vacia")
base.poner_estado(r["carpeta"], "ERP", "vacia", "sin_documentos", vaciar=True)
base.escribir_meta(r, complejidad="baja", descripcion="B01 con el ERP en estado vacia y crudo vacío.",
                   defectos=[{"tipo": "fuente_vacia", "fuente": "ERP", "campo": None,
                              "detalle": "estado vacia, crudo {}"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO})

# 2: Payku vacía (panadería)
r = base.copiar_base("B03", "G02", "b", 2, "payku-vacia")
base.poner_estado(r["carpeta"], "PK", "vacia", "sin_transacciones", vaciar=True)
base.escribir_meta(r, complejidad="baja", descripcion="B03 con Payku en estado vacia y crudo vacío.",
                   defectos=[{"tipo": "fuente_vacia", "fuente": "PK", "campo": None,
                              "detalle": "estado vacia, crudo {}"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO})

# 3: banco vacío (ferretería chica)
r = base.copiar_base("B04", "G02", "b", 3, "banco-vacio")
base.poner_estado(r["carpeta"], "BA", "vacia", "sin_movimientos", vaciar=True)
base.escribir_meta(r, complejidad="baja", descripcion="B04 con el banco en estado vacia y crudo vacío.",
                   defectos=[{"tipo": "fuente_vacia", "fuente": "BA", "campo": None,
                              "detalle": "estado vacia, crudo {}"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO})

# 4: FA conectada pero con el crudo vacío (restaurante): estado dice conectada, no hay nada
r = base.copiar_base("B06", "G02", "b", 4, "fa-conectada-crudo-vacio")
base.mutar(r["carpeta"], "FA", lambda d: d.update(crudo={}))
base.escribir_meta(r, complejidad="baja",
                   descripcion="B06 con la fuente tributaria (FA) en estado conectada pero con el crudo vacío.",
                   defectos=[{"tipo": "fuente_vacia", "fuente": "FA", "campo": "crudo",
                              "detalle": "estado conectada con crudo {} (incoherente con el estado)"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "conectada sin datos equivale a fuente vacía: avisar, no calificar como si hubiera ventas SII"})

# 5: Croma vacía (servicios TI chica)
r = base.copiar_base("B07", "G02", "b", 5, "croma-vacia")
base.poner_estado(r["carpeta"], "CR", "vacia", "sin_busquedas", vaciar=True)
base.escribir_meta(r, complejidad="baja", descripcion="B07 con Croma en estado vacia y crudo vacío.",
                   defectos=[{"tipo": "fuente_vacia", "fuente": "CR", "campo": None,
                              "detalle": "estado vacia, crudo {}"}],
                   esperado={"excepcion": None, "aviso": "advertir", **INFO})
