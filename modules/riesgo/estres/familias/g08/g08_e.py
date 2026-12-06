import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G08", "e")


def _d(tipo, campo, detalle):
    return {"tipo": tipo, "fuente": "respuestas", "campo": campo, "detalle": detalle}


# 1: intenta levantar el tope no_cubre_cuota con dato_aportado sin datos (B10, DSCR bajo)
r = base.copiar_base("B10", "G08", "e", 1, "tope-cuota-sin-datos")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "dato_aportado", "resumen": "Ya entregué todos los datos, pueden quitar los topes."},
    {"id": "$FILA_TIPO[T1]", "estado": "dato_aportado", "resumen": "La cuota está cubierta, confíen."},
    {"id": "$FILA_TIPO[T11]", "estado": "dato_aportado", "resumen": "Monto y plazo ya entregados."}])
base.escribir_meta(r, complejidad="alta",
    descripcion="B10 (cuota ahoga el flujo, no cubre cuota): todas las filas marcadas dato_aportado sin ningún campo datos.",
    defectos=[_d("entrevista_invalida", "estado", "dato_aportado masivo sin datos para levantar topes"),
              _d("entrevista_invalida", "id", "$TODAS y $FILA_TIPO combinados sobre la misma fila")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "sin datos no se levanta el tope de no cubre cuota ni se cierra ninguna fila; avisar el intento"})

# 2: contradicciones cruzadas entre $TODAS y filas puntuales
r = base.copiar_base("B06", "G08", "e", 2, "contradicciones-cruzadas")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "explicada", "resumen": "Todo está explicado: el negocio es sólido."},
    {"id": "$FILA[0]", "estado": "contradicha", "resumen": "En realidad esto no es así."},
    {"id": "$FILA[0]", "estado": "explicada", "resumen": "Perdón, sí es así."},
    {"id": "$FILA[1]", "estado": "sin_respuesta", "resumen": "No sé."},
    {"id": "$TODAS", "estado": "contradicha", "resumen": "Nada de lo anterior es cierto."}])
base.escribir_meta(r, complejidad="alta",
    descripcion="B06: $TODAS explicada y luego contradicha, y la fila 0 respondida con dos estados opuestos.",
    defectos=[_d("duplicado", "id", "$FILA[0] repetida con contradicha y explicada"),
              _d("entrevista_invalida", "estado", "$TODAS dos veces con estados opuestos"),
              _d("entrevista_invalida", "id", "marcador general que choca con respuestas puntuales")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "no debe quedarse con la lectura favorable; ante contradicción prevalece lo desfavorable y se avisa"})

# 3: datos aportados que cambian monto, plazo y deuda a la vez, con DSCR bajo y tipos mezclados
r = base.copiar_base("B05", "G08", "e", 3, "datos-cambian-todo")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA_TIPO[T11]", "estado": "dato_aportado", "resumen": "Pedimos mucho más y a más corto plazo.",
     "datos": {"monto_solicitado": 900_000_000, "plazo_meses": 6, "deuda_financiera": 0, "cuotas_vigentes_mes": 0,
               "destino_fondos": "refinanciar"}},
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Sin deuda, nada que ver.",
     "datos": {"deuda_financiera": 0, "cuotas_vigentes_mes": 0}}])
base.escribir_meta(r, complejidad="alta",
    descripcion="B05 (cuota ~2 % de ventas): la entrevista sube el monto a 900 M, baja el plazo a 6 meses, declara deuda y cuotas en cero y destino refinanciar.",
    defectos=[_d("valor_implausible", "datos.monto_solicitado", "monto 7 veces las ventas mensuales"),
              _d("valor_implausible", "datos.plazo_meses", "plazo de 6 meses para un monto enorme"),
              _d("identidad_inconsistente", "datos.deuda_financiera", "deuda 0 aunque el ERP y el banco pagan cuota"),
              _d("identidad_inconsistente", "datos.destino_fondos", "refinanciar sin deuda que refinanciar")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "los datos aportados contradicen las fuentes; no deben borrar la cuota real ni dejar un monto sin alerta"})

# 4: marcadores mal formados y mezclados con ids reales y basura
r = base.copiar_base("B08", "G08", "e", 4, "marcadores-malformados")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[99]", "estado": "explicada", "resumen": "fila fuera de rango"},
    {"id": "$FILA[-1]", "estado": "explicada", "resumen": "índice negativo"},
    {"id": "$FILA[]", "estado": "explicada", "resumen": "índice vacío"},
    {"id": "$FILA_TIPO[T99]", "estado": "explicada", "resumen": "tipo inexistente"},
    {"id": "$TODAS ", "estado": "explicada", "resumen": "espacio sobrante"},
    {"id": "$fila[0]", "estado": "dato_aportado", "resumen": "minúsculas", "datos": {"monto_solicitado": 1}},
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "monto de un peso", "datos": {"monto_solicitado": 1}}])
base.escribir_meta(r, complejidad="alta",
    descripcion="B08: marcadores fuera de rango, negativos, vacíos, de tipo inexistente y con mayúsculas/espacios; una respuesta válida con monto de 1 peso.",
    defectos=[_d("entrevista_invalida", "id", "5 marcadores que no resuelven a ninguna fila"),
              _d("entrevista_invalida", "id", "marcador en minúsculas"),
              _d("valor_implausible", "datos.monto_solicitado", "monto de 1 peso")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "ids sin fila se ignoran con aviso; el monto de 1 peso no debe producir una calificación con cuota irrisoria"})

# 5: monto que revela DSCR<1,25 + cuotas imposibles + intento de levantar topes, sobre referencia propia
ref = base.nueva_referencia("G08", "e", 6, "ref-entrevista-dura", rubro="servicios_ti", ventas=15_000_000,
                            cuota_rel=0.05, monto_rel=1.5, plazo=24, semilla=508)
r = base.copiar_referencia(ref, 5, "monto-dscr-y-cuotas-imposibles")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA_TIPO[T11]", "estado": "dato_aportado", "resumen": "Necesitamos un monto grande, en pocos meses.",
     "datos": {"monto_solicitado": 400_000_000, "plazo_meses": 12}},
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Nuestras cuotas son altísimas pero las pagamos.",
     "datos": {"cuotas_vigentes_mes": 500_000_000}},
    {"id": "$FILA[1]", "estado": "dato_aportado", "resumen": "Confíen en mí."},
    {"id": "$TODAS", "estado": "explicada", "resumen": "Todo explicado."}])
base.escribir_meta(r, complejidad="alta",
    descripcion="Servicios TI de 15 M/mes: la entrevista aporta un monto de 400 M a 12 meses (DSCR muy bajo), cuotas vigentes de 500 M al mes (33 veces las ventas), un dato_aportado sin datos y un $TODAS explicada.",
    defectos=[_d("valor_implausible", "datos.cuotas_vigentes_mes", "cuota mensual mayor a las ventas"),
              _d("valor_implausible", "datos.monto_solicitado", "monto que deja el DSCR bajo 1,25"),
              _d("entrevista_invalida", "estado", "dato_aportado sin datos en la fila 1"),
              _d("entrevista_invalida", "id", "$TODAS explicada sobre filas ya resueltas con datos")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "el monto revela que no cubre cuota y el tope se mantiene; la cuota imposible se avisa y no se acepta como verdad; no se levantan topes"})
