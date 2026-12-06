import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G08", "d")


def _d(tipo, campo, detalle):
    return {"tipo": tipo, "fuente": "respuestas", "campo": campo, "detalle": detalle}


def _e(aviso, nota):
    return {"excepcion": None, "aviso": aviso, "nota": nota}


# 1: $TODAS explicada y luego una fila contradicha
r = base.copiar_base("B03", "G08", "d", 1, "todas-contradicha")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "explicada", "resumen": "Todo lo que preguntan está explicado, no hay nada pendiente."},
    {"id": "$FILA[0]", "estado": "contradicha", "resumen": "En realidad esa cifra no es la que declaré."}])
base.escribir_meta(r, complejidad="media", descripcion="B03: $TODAS explicada y $FILA[0] contradicha en la misma lista.",
    defectos=[_d("entrevista_invalida", "id", "$TODAS dice explicada y una fila lo niega")],
    esperado=_e("advertir", "la contradicción no puede resolverse a favor de la pyme: la fila contradicha manda y se avisa"))

# 2: $TODAS sin_respuesta y luego una fila explicada
r = base.copiar_base("B04", "G08", "d", 2, "todas-sin-respuesta-fila-explicada")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "sin_respuesta", "resumen": "No quiero responder nada de esto."},
    {"id": "$FILA[0]", "estado": "explicada", "resumen": "Esta sí la explico: es un contrato puntual."}])
base.escribir_meta(r, complejidad="media", descripcion="B04: $TODAS sin_respuesta y $FILA[0] explicada.",
    defectos=[_d("entrevista_invalida", "id", "$TODAS sin respuesta contradicha por una fila explicada")],
    esperado=_e("advertir", "el orden de las respuestas no debe cambiar el resultado en silencio; avisar la inconsistencia"))

# 3: mezcla de marcadores sobre la misma fila
r = base.copiar_base("B06", "G08", "d", 3, "marcadores-mezclados")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "explicada", "resumen": "Primera fila explicada."},
    {"id": "$TODAS", "estado": "contradicha", "resumen": "Todo lo anterior es falso."},
    {"id": "$FILA_TIPO[T1]", "estado": "explicada", "resumen": "Las filas T1 están explicadas."},
    {"id": "$FILA[0]", "estado": "sin_respuesta", "resumen": "Mejor no digo nada de la primera."}])
base.escribir_meta(r, complejidad="media", descripcion="B06: $FILA[0] dos veces, $TODAS contradicha y $FILA_TIPO[T1] explicada.",
    defectos=[_d("duplicado", "id", "$FILA[0] repetida con estados distintos"),
              _d("entrevista_invalida", "id", "$TODAS y $FILA_TIPO[T1] se pisan con respuestas por fila")],
    esperado=_e("advertir", "ninguna explicada debe levantar un tope si otra respuesta la contradice; avisar"))

# 4: dato_aportado con datos y $TODAS explicada encima
r = base.copiar_base("B07", "G08", "d", 4, "todas-explicada-con-datos-contrarios")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "explicada", "resumen": "Todo está en orden, nada que corregir."},
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Corrijo el monto: es mucho mayor.",
     "datos": {"monto_solicitado": 60_000_000}}])
base.escribir_meta(r, complejidad="media", descripcion="B07 (ventas 5 M): $TODAS dice nada que corregir y luego aporta monto de 60 M.",
    defectos=[_d("entrevista_invalida", "id", "$TODAS 'nada que corregir' contradicha por un dato aportado"),
              _d("valor_implausible", "datos.monto_solicitado", "monto 12 veces las ventas mensuales")],
    esperado=_e("advertir", "el monto aportado cambia la solicitud y su DSCR; no tomarlo en silencio y avisar la contradicción"))

# 5 (alta): datos que cambian monto, plazo y deuda a la vez, con $TODAS y marcadores cruzados
r = base.copiar_base("B10", "G08", "d", 5, "datos-monto-plazo-deuda-cruzados")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "explicada", "resumen": "Todo explicado."},
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Cambio la solicitud completa.",
     "datos": {"monto_solicitado": 2_000_000, "plazo_meses": 120, "deuda_financiera": 0, "cuotas_vigentes_mes": 0}},
    {"id": "$FILA_TIPO[T1]", "estado": "contradicha", "resumen": "Lo que dije de T1 no vale."},
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Otra vez, con otras cifras.",
     "datos": {"monto_solicitado": 90_000_000, "plazo_meses": 6, "deuda_financiera": 50_000_000}}])
base.escribir_meta(r, complejidad="alta",
    descripcion="B10 (DSCR bajo): $TODAS explicada, $FILA[0] dos veces con datos opuestos (monto 2 M/plazo 120/deuda 0 vs 90 M/plazo 6/deuda 50 M) y $FILA_TIPO[T1] contradicha.",
    defectos=[_d("duplicado", "id", "$FILA[0] aporta datos dos veces con cifras opuestas"),
              _d("entrevista_invalida", "id", "$TODAS explicada contradicha por $FILA_TIPO[T1]"),
              _d("valor_implausible", "datos.plazo_meses", "plazo 120 meses y luego 6"),
              _d("identidad_inconsistente", "datos.deuda_financiera", "deuda 0 con cuotas 0 y luego 50 M")],
    esperado=_e("advertir", "monto, plazo y deuda cambian a la vez y se pisan: no dejar que lo último o lo más favorable "
                            "rebaje el riesgo del B10 sin aviso; calificar con alerta o bloquear"))
