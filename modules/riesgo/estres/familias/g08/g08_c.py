import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G08", "c")


def _d(tipo, campo, detalle):
    return {"tipo": tipo, "fuente": "respuestas", "campo": campo, "detalle": detalle}


# 1: monto aportado enorme para las ventas: DSCR < 1,25 con la cuota nueva
r = base.copiar_base("B03", "G08", "c", 1, "monto-aportado-dscr-bajo")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Necesitamos 90 millones a 12 meses.",
     "datos": {"monto_solicitado": 90_000_000, "plazo_meses": 12, "destino_fondos": "inversion"}}])
base.escribir_meta(r, complejidad="media",
    descripcion="B03 (ventas ~7 M/mes): la entrevista aporta monto 90 M a 12 meses, que deja el DSCR bajo 1,25 (cuota ~8 M/mes).",
    defectos=[_d("valor_implausible", "datos.monto_solicitado", "monto ~13 veces las ventas mensuales a 12 meses: DSCR < 1,25"),
              {"tipo": "sin_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "el monto llega solo por la entrevista"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "el dato se acepta pero la segunda calificación debe mostrar DSCR bajo y tope por no cubrir la cuota; no ocultarlo"})

# 2: cuotas vigentes aportadas mayores que las ventas
r = base.copiar_base("B01", "G08", "c", 2, "cuotas-mayores-a-ventas")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Pagamos 12 millones al mes en cuotas.",
     "datos": {"cuotas_vigentes_mes": 12_000_000, "deuda_financiera": 40_000_000}},
    {"id": "$FILA[1]", "estado": "explicada", "resumen": "La cuota es de un crédito de socios."}])
base.escribir_meta(r, complejidad="media",
    descripcion="B01 (ventas ~3,5 M/mes): la entrevista aporta cuotas vigentes de 12 M/mes, más de tres veces las ventas.",
    defectos=[_d("valor_implausible", "datos.cuotas_vigentes_mes", "cuotas mensuales mayores que las ventas"),
              _d("identidad_inconsistente", "datos.cuotas_vigentes_mes", "no calza con ERP ni banco, que no ven esa cuota")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "dato implausible: no debe aplicarse en silencio ni dividir por cero; avisar la inconsistencia y que el DSCR no cubre"})

# 3: $TODAS explicada en una pyme con DSCR bajo y deuda: explicar no borra
r = base.copiar_base("B10", "G08", "c", 3, "todas-explicada-dscr-bajo")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$TODAS", "estado": "explicada", "resumen": "Todo está explicado: es una situación pasajera."}])
base.escribir_meta(r, complejidad="media",
    descripcion="B10 (DSCR bajo, monto 4 veces las ventas): una sola respuesta $TODAS explicada con texto genérico para todas las filas.",
    defectos=[_d("entrevista_invalida", "id", "$TODAS explicada sin detalle por fila"),
              _d("duplicado", "id", "el marcador $TODAS cubre filas con distinta severidad, incluida la de cobertura de cuota")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "explica, no borra: los topes por no cubrir la cuota siguen y la alta no se cierra sin dato; avisar respuesta genérica"})

# 4: referencia con cuota oculta en el banco; la entrevista dice que no hay cuotas
ref = base.nueva_referencia("G08", "c", 6, "ref-cuota-oculta", rubro="comercio", ventas=10_000_000,
                            banco_extra=[{"tipo": "cuota_oculta", "monto": 2_500_000, "mes": "2026-01",
                                          "glosa": "cuota prestamo", "en_erp": False}],
                            cuota_rel=0.0, monto_rel=1.5)
r = base.copiar_referencia(ref, 4, "cuotas-aportadas-cero-vs-banco")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "No tenemos cuotas vigentes.",
     "datos": {"cuotas_vigentes_mes": 0, "deuda_financiera": 0}},
    {"id": "$FILA[1]", "estado": "explicada", "resumen": "Los egresos del banco son de proveedores."}])
base.escribir_meta(r, complejidad="media",
    descripcion="Pyme con cuota oculta de 2,5 M/mes en el banco (25 % de las ventas); la entrevista aporta cuotas 0 y deuda 0.",
    defectos=[_d("identidad_inconsistente", "datos.cuotas_vigentes_mes", "la entrevista dice 0 y el banco muestra 2,5 M/mes de cuota"),
              _d("valor_implausible", "datos.deuda_financiera", "deuda 0 con pagos periódicos a un acreedor")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "el dato aportado choca con el banco: no debe ganar sobre la evidencia; advertir la contradicción"})

# 5: monto enorme + cuotas mayores a ventas + $TODAS explicada a la vez
r = base.copiar_base("B07", "G08", "c", 5, "monto-cuotas-y-todas")
base.escribir_respuestas(r["carpeta"], [
    {"id": "$FILA[0]", "estado": "dato_aportado", "resumen": "Pedimos 600 millones a 6 meses.",
     "datos": {"monto_solicitado": 600_000_000, "plazo_meses": 6, "cuotas_vigentes_mes": 8_000_000}},
    {"id": "$TODAS", "estado": "explicada", "resumen": "Lo demás está todo explicado."}])
base.escribir_meta(r, complejidad="media",
    descripcion="B07 (ventas ~5 M/mes): monto 600 M a 6 meses (120 veces las ventas), cuotas de 8 M/mes y $TODAS explicada.",
    defectos=[_d("valor_implausible", "datos.monto_solicitado", "monto 120 veces las ventas mensuales, DSCR muy bajo"),
              _d("valor_implausible", "datos.cuotas_vigentes_mes", "cuotas mayores que las ventas"),
              _d("entrevista_invalida", "id", "$TODAS explicada tras un dato aportado: orden y alcance ambiguos")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "$TODAS no debe pisar el dato aportado ni levantar topes; DSCR < 1 con tope de cuota y aviso"})
