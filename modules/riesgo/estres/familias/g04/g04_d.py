import os, sys, copy
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G04", "d")

# 1: Payku con JSON truncado (restaurante)
r = base.copiar_base("B06", "G04", "d", 1, "pk-json-truncado")
c = r["carpeta"]
base.escribir_texto(c, "PK", '{"estado": "conectada", "crudo": {"transacciones": [{"id": 1, "status": "success", "amount": 4500')
base.escribir_meta(r, complejidad="media", descripcion="B06 con el archivo de Payku cortado a mitad (JSON inválido).",
                   defectos=[{"tipo": "json_invalido", "fuente": "PK", "campo": None, "detalle": "JSON truncado en medio de una transacción"}],
                   esperado={"excepcion": "JSONDecodeError", "aviso": "advertir",
                             "nota": "la fuente debe quedar fallida con motivo claro; no debe tumbar la carga ni leerse como 'sin ventas Payku' sin avisar"})

# 2: ERP con archivo vacío (0 bytes) (almacén grande)
r = base.copiar_base("B02", "G04", "d", 2, "erp-archivo-vacio")
base.escribir_texto(r["carpeta"], "ERP", "")
base.escribir_meta(r, complejidad="media", descripcion="B02 con el archivo del ERP de 0 bytes.",
                   defectos=[{"tipo": "json_invalido", "fuente": "ERP", "campo": None, "detalle": "archivo vacío, no es JSON"}],
                   esperado={"excepcion": "JSONDecodeError", "aviso": "advertir",
                             "nota": "sin ERP no hay costos ni caja interna: calificar con alerta de fuente caída o bloquear, nunca asumir costos cero"})

# 3: numero_fiscal None en todos los documentos del ERP (servicios TI grande)
r = base.copiar_base("B08", "G04", "d", 3, "erp-numero-fiscal-none")
c = r["carpeta"]


def sin_folio(d):
    docs = d["crudo"].get("documentos", [])
    for x in docs:
        if "numero_fiscal" in x:
            x["numero_fiscal"] = None


base.mutar(c, "ERP", sin_folio)
base.escribir_meta(r, complejidad="media", descripcion="B08 con numero_fiscal = None en todos los documentos del ERP.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "ERP", "campo": "documentos[].numero_fiscal",
                              "detalle": "folio nulo en todos los documentos (no se pueden cruzar con el SII)"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no debe caer por None ni emparejar todos los documentos entre sí; el cruce con FA queda sin evidencia"})

# 4: dos fuentes con JSON inválido: banco y SII (construcción)
r = base.copiar_base("B09", "G04", "d", 4, "ba-fa-json-invalido")
c = r["carpeta"]
base.escribir_texto(c, "BA", "{'estado': 'conectada', 'crudo': {'movimientos': [}")
base.escribir_texto(c, "FA", "<html><body>502 Bad Gateway</body></html>")
base.escribir_meta(r, complejidad="media", descripcion="B09 con el banco (comillas simples, llaves rotas) y el SII (una página HTML de error) como JSON inválido.",
                   defectos=[{"tipo": "json_invalido", "fuente": "BA", "campo": None, "detalle": "JSON con comillas simples y corchetes rotos"},
                             {"tipo": "json_invalido", "fuente": "FA", "campo": None, "detalle": "el archivo contiene HTML de un 502, no JSON"}],
                   esperado={"excepcion": "JSONDecodeError", "aviso": "bloquear",
                             "nota": "sin banco ni SII no hay con qué verificar ventas ni caja: no se debe calificar"})

# 5 (alta): expediente.json armado con la forma de senales y boletas del SII contadas dos veces (ferretería grande)
r = base.copiar_base("B05", "G04", "d", 5, "expediente-boletas-doble")
c = r["carpeta"]
exp = copy.deepcopy(base.cargar(c))
exp["id"] = "00000000-0000-4000-8000-0000000000d5"
exp["creado_en"] = "2026-12-06T11:00:00+00:00"
fa = exp["fuentes"]["FA"]["crudo"]
for k in list(fa):
    if k.startswith("boletas_") and isinstance(fa[k], dict):
        fila = fa[k].get("data") or []
        fa[k]["data"] = fila + copy.deepcopy(fila)   # el mismo total mensual, dos veces
base.escribir_expediente(c, exp)
base.escribir_meta(r, complejidad="alta", descripcion="B05 entregada como expediente.json (forma de senales) con el total mensual de boletas del SII repetido dos veces en los 13 meses.",
                   defectos=[{"tipo": "doble_conteo", "fuente": "FA", "campo": "boletas_AAAAMM.data",
                              "detalle": "la fila 'Total Oper. del mes Boleta Electr.' aparece dos veces cada mes: las boletas suman 2x"},
                             {"tipo": "forma_produccion", "fuente": "varias", "campo": None,
                              "detalle": "el set llega como expediente.json ya armado, sin pyme.json ni pasar por armar_expediente"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "las ventas SII quedan infladas ~2x en la parte de boletas y no cuadran con Payku/banco; debe levantar inconsistencia entre fuentes, no premiar el exceso"})
