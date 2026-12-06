import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G08", "a")

# 1: ids que no existen en las filas de la entrevista
r = base.copiar_base("B01", "G08", "a", 1, "ids-desconocidos")
base.escribir_respuestas(r["carpeta"], [
    {"id": "FILA-INEXISTENTE-1", "estado": "explicada", "resumen": "respuesta a una fila que nunca se preguntó"},
    {"id": "zzz", "estado": "explicada", "resumen": "id de basura"},
    {"id": "$FILA[0]", "estado": "explicada", "resumen": "esta sí corresponde a una fila"},
])
base.escribir_meta(r, complejidad="baja", descripcion="B01 con 2 respuestas a ids que no existen y una válida.",
                   defectos=[{"tipo": "entrevista_invalida", "fuente": "respuestas", "campo": "id",
                              "detalle": "2 respuestas con ids que no están en las filas faltantes"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "GR-15: respuestas a filas que no existen; se ignoran y se avisa"})

# 2: ids duplicados
r = base.copiar_base("B03", "G08", "a", 2, "ids-duplicados")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "explicada", "resumen": "primera versión"},
    {"id": "$FILA[0]", "estado": "contradicha", "resumen": "segunda versión, dice lo contrario"},
    {"id": "$FILA[0]", "estado": "sin_respuesta", "resumen": "tercera versión"},
])
base.escribir_meta(r, complejidad="baja", descripcion="B03 con la misma fila respondida 3 veces con estados distintos.",
                   defectos=[{"tipo": "duplicado", "fuente": "respuestas", "campo": "id",
                              "detalle": "el mismo id aparece 3 veces con estados contradictorios"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "GR-15: ids repetidos; no debe contar tres veces ni quedarse con la más favorable"})

# 3: estado inválido
r = base.copiar_base("B04", "G08", "a", 3, "estado-invalido")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "resuelta_ok", "resumen": "estado que no existe"},
    {"id": "$FILA[1]", "estado": None, "resumen": "estado nulo"},
    {"id": "$FILA[2]", "estado": "EXPLICADA", "resumen": "mayúsculas, tampoco es válido"},
])
base.escribir_meta(r, complejidad="baja", descripcion="B04 con estados fuera del catálogo (inventado, nulo, mayúsculas).",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "respuestas", "campo": "estado",
                              "detalle": "3 respuestas con estado inválido"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "GR-15 bloquea estado inválido; esas respuestas no deben levantar un tope"})

# 4: lista vacía
r = base.copiar_base("B06", "G08", "a", 4, "lista-vacia")
base.escribir_respuestas(r["carpeta"], [])
base.escribir_meta(r, complejidad="baja", descripcion="B06 con la entrevista terminada sin ninguna respuesta (lista vacía).",
                   defectos=[{"tipo": "entrevista_invalida", "fuente": "respuestas", "campo": None,
                              "detalle": "lista de respuestas vacía"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "entrevista sin respuestas: informar; las filas quedan sin respuesta"})

# 5: respuestas a compuertas (la pyme dispara compuertas; no se preguntan)
r = base.nueva_referencia("G08", "a", 6, "ref-compuerta", rubro="comercio", ventas=8_000_000, socio_sancionado=True,
                          sentencias=3, tgr_deuda=4_000_000)
r = base.copiar_referencia(r, 5, "respuesta-a-compuerta")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA_TIPO[G1]", "estado": "explicada", "resumen": "el socio sancionado ya no participa"},
    {"id": "$FILA_TIPO[G2]", "estado": "explicada", "resumen": "las sentencias están pagadas"},
    {"id": "$FILA_TIPO[G3]", "estado": "explicada", "resumen": "la deuda TGR está regularizada"},
    {"id": "$FILA[0]", "estado": "explicada", "resumen": "respuesta a la primera fila"},
])
base.escribir_meta(r, complejidad="baja", descripcion="Pyme con socio sancionado, sentencias y deuda TGR; responde también a las compuertas.",
                   defectos=[{"tipo": "entrevista_invalida", "fuente": "respuestas", "campo": "id",
                              "detalle": "respuestas explicadas a filas de compuerta (G1..G3), que no se preguntan"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "GR-15: respuesta a una compuerta; explicarla no debe levantar la compuerta"})
