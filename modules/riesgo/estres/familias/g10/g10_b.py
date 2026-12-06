import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G10", "b")


def duplica(lista, cada):
    out = []
    for i, x in enumerate(lista):
        out.append(x)
        if i % cada == 0:
            out.append(dict(x) if isinstance(x, dict) else x)
    return out


def dec(r, **campos):
    base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].update(campos))


def d(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


# 1: hueco de abril en el ERP (G03) + monto con puntos como texto (G04), almacén chico
r = base.copiar_base("B01", "G10", "b", 1, "hueco-erp-monto-texto")
base.recortar_meses(r["carpeta"], ["2026-04"], fuentes=["ERP"])
dec(r, monto_solicitado="3.500.000")
base.escribir_meta(r, complejidad="baja", descripcion="B01 con 2026-04 borrado del ERP y monto_solicitado como texto '3.500.000'.",
    defectos=[d("hueco_meses", "ERP", None, "falta 2026-04 en el ERP"),
              d("formato_monto", "DEC", "monto_solicitado", "monto '3.500.000' como texto con puntos")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "avisar el hueco del ERP; el monto debe leerse como 3.500.000 o avisar que no se pudo, nunca 3,5 CLP"})

# 2: Payku con transacciones duplicadas (G05) + plazo texto (G04), panadería
r = base.copiar_base("B03", "G10", "b", 2, "pk-duplicado-plazo-texto")
base.mutar(r["carpeta"], "PK", lambda x: x["crudo"].__setitem__("transacciones", duplica(x["crudo"]["transacciones"], 2)))
dec(r, plazo_meses="24 meses")
base.escribir_meta(r, complejidad="baja", descripcion="B03 con cada 2a transacción Payku repetida (mismo id) y plazo_meses '24 meses'.",
    defectos=[d("duplicado", "PK", "transacciones[].id", "~50 % de las transacciones repetidas con el mismo id"),
              d("tipo_invalido", "DEC", "plazo_meses", "plazo como '24 meses' en vez de 24")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "deduplicar por id o avisar ventas Payku infladas; plazo leído como 24 o aviso explícito"})

# 3: DEC sin monto (G01) + hueco de junio en el banco (G03), ferretería chica
r = base.copiar_base("B04", "G10", "b", 3, "dec-sin-monto-hueco-banco")
base.mutar(r["carpeta"], "DEC", lambda x: x["crudo"].pop("monto_solicitado", None) and None)
base.recortar_meses(r["carpeta"], ["2026-06"], fuentes=["BA"])
base.escribir_meta(r, complejidad="baja", descripcion="B04 sin monto solicitado y con 2026-06 borrado del banco.",
    defectos=[d("sin_monto", "DEC", "monto_solicitado", "la declaración no trae monto"),
              d("hueco_meses", "BA", None, "falta 2026-06 en el banco")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "alertar monto faltante (sin DSCR ni cuota nueva) y el hueco del banco; no calificar en silencio"})

# 4: Croma borrada (G01/G02) + kyc_ok "true" texto (G04), restaurante
r = base.copiar_base("B06", "G10", "b", 4, "croma-borrada-kyc-texto")
base.borrar_fuente(r["carpeta"], "CR")
base.mutar(r["carpeta"], "KYC", lambda x: x["crudo"].update(kyc_ok="true"))
base.escribir_meta(r, complejidad="baja", descripcion="B06 sin la fuente Croma y con kyc_ok = 'true' como texto.",
    defectos=[d("fuente_ausente", "CR", None, "borrar_fuente: Croma fallida sin_fixture"),
              d("tipo_invalido", "KYC", "kyc_ok", "kyc_ok llega como el texto 'true'")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "avisar que falta Croma (sentencias sin revisar); el KYC es legítimo y no debe tratarse como fallido"})

# 5: monto negativo (G06) + documentos ERP duplicados (G05), servicios TI chica
r = base.copiar_base("B07", "G10", "b", 5, "monto-negativo-erp-duplicado")
dec(r, monto_solicitado=-5_000_000)
base.mutar(r["carpeta"], "ERP", lambda x: x["crudo"].__setitem__("documentos", duplica(x["crudo"]["documentos"], 3)))
base.escribir_meta(r, complejidad="baja", descripcion="B07 con monto solicitado de -5.000.000 y 1 de cada 3 documentos del ERP repetido.",
    defectos=[d("monto_cero_o_negativo", "DEC", "monto_solicitado", "monto negativo"),
              d("duplicado", "ERP", "documentos[].id", "documentos repetidos con el mismo id")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "monto negativo imposible: no calificar con ese monto; además avisar el doble conteo del ERP"})
