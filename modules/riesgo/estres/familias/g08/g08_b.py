import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G08", "b")


def _d(tipo, campo, detalle):
    return {"tipo": tipo, "fuente": "respuestas", "campo": campo, "detalle": detalle}


# 1: monto como texto
r = base.copiar_base("B03", "G08", "b", 1, "datos-monto-texto")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "aportado", "resumen": "Subo el monto a lo que necesito de verdad.",
     "datos": {"monto_solicitado": "ocho millones de pesos"}}])
base.escribir_meta(r, complejidad="baja", descripcion="B03: respuesta con datos.monto_solicitado como texto libre.",
    defectos=[_d("tipo_invalido", "datos.monto_solicitado", "monto como texto, no número")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "no debe romper ni usar el texto como monto; ignorar el dato o avisar que no se pudo leer"})

# 2: plazo negativo
r = base.copiar_base("B01", "G08", "b", 2, "datos-plazo-negativo")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "aportado", "resumen": "El plazo que quiero es otro.",
     "datos": {"plazo_meses": -12}}])
base.escribir_meta(r, complejidad="baja", descripcion="B01: respuesta con datos.plazo_meses = -12.",
    defectos=[_d("valor_imposible", "datos.plazo_meses", "plazo negativo")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "un plazo negativo no puede entrar al cálculo de la cuota; descartar y avisar"})

# 3: dato_aportado sin datos (estado aportado, sin campo datos)
r = base.copiar_base("B04", "G08", "b", 3, "aportado-sin-datos")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Te paso las cuotas que pagamos cada mes."},
    {"id": "$FILA[1]", "estado": "dato_aportado", "resumen": "Tenemos otro crédito, lo detallo luego."}])
base.escribir_meta(r, complejidad="baja", descripcion="B04: dos respuestas dato_aportado sin el campo datos.",
    defectos=[_d("entrevista_invalida", "estado", "dato_aportado sin datos que lo respalden")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "sin datos no hay nada que aplicar: no puede levantar topes ni cambiar cifras; avisar"})

# 4: textos enormes en resumen
r = base.copiar_base("B06", "G08", "b", 4, "resumen-enorme")
txt = ("Nuestro negocio crece cada mes y los clientes están contentos. " * 3000)
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "explicado", "resumen": txt},
    {"id": "$FILA[1]", "estado": "explicado", "resumen": txt[:100_000]}])
base.escribir_meta(r, complejidad="baja", descripcion="B06: dos resúmenes de ~190.000 y 100.000 caracteres.",
    defectos=[_d("volumen", "resumen", "textos de cientos de miles de caracteres"),
              _d("entrevista_invalida", "resumen", "respuesta desmedida")],
    esperado={"excepcion": None, "aviso": "informar",
              "nota": "debe procesarse sin colgarse ni explotar el informe; truncar el texto al mostrarlo"})

# 5: mezcla: monto negativo, plazo texto, deuda lista
r = base.copiar_base("B07", "G08", "b", 5, "datos-mezcla-tipos")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "aportado", "resumen": "Corrijo varias cifras.",
     "datos": {"monto_solicitado": -5_000_000, "plazo_meses": "24", "deuda_financiera": [1, 2, 3]}},
    {"id": "$FILA[1]", "estado": "aportado", "resumen": "Más datos.",
     "datos": {"cuotas_vigentes_mes": None, "destino_fondos": 7}}])
base.escribir_meta(r, complejidad="baja", descripcion="B07: monto negativo, plazo como texto, deuda como lista, cuota nula, destino numérico.",
    defectos=[_d("monto_cero_o_negativo", "datos.monto_solicitado", "monto negativo"),
              _d("tipo_invalido", "datos.plazo_meses", "plazo como texto"),
              _d("tipo_invalido", "datos.deuda_financiera", "deuda como lista"),
              _d("tipo_invalido", "datos.destino_fondos", "destino numérico")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "ninguno de esos datos es utilizable; no deben cambiar la solicitud ni romper la evaluación"})
