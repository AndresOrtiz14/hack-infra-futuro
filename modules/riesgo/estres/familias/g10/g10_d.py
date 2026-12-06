import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G10", "d")


def dec(r, **campos):
    base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].update(campos))


def d(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


def dup_nuevo_id(lista, cada, pref):
    out = []
    for i, x in enumerate(lista):
        out.append(x)
        if i % cada == 0:
            y = dict(x)
            y["id"] = f"{pref}{i}"
            out.append(y)
    return out


# 1: hueco BA + fecha dd/mm/aaaa en ERP + plazo texto (media)
r = base.copiar_base("B02", "G10", "d", 1, "hueco-banco-fecha-erp-plazo-texto")
base.recortar_meses(r["carpeta"], ["2026-05"], fuentes=["BA"])
def f_fecha(x):
    for doc in x["crudo"]["documentos"][:15]:
        a, m, dd = doc["fecha"].split("-")
        doc["fecha"] = f"{dd}/{m}/{a}"
base.mutar(r["carpeta"], "ERP", f_fecha)
dec(r, plazo_meses="veinticuatro")
base.escribir_meta(r, complejidad="media", descripcion="B02 con 2026-05 borrado del banco, 15 documentos ERP con fecha dd/mm/aaaa y plazo_meses como texto.",
    defectos=[d("hueco_meses", "BA", None, "falta 2026-05 en el banco"),
              d("formato_fecha", "ERP", "documentos[].fecha", "15 fechas como dd/mm/aaaa"),
              d("tipo_invalido", "DEC", "plazo_meses", "plazo 'veinticuatro' en vez de número")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "avisar hueco del banco, fechas ilegibles del ERP y plazo no numérico; no usar plazo por defecto en silencio"})

# 2: PK fallida + monto con símbolo + movimientos del banco con id nuevo duplicados (media)
r = base.copiar_base("B05", "G10", "d", 2, "pk-fallida-monto-simbolo-banco-doble")
base.poner_estado(r["carpeta"], "PK", "fallida", "timeout")
dec(r, monto_solicitado="$72.000.000")
base.mutar(r["carpeta"], "BA", lambda x: x["crudo"].__setitem__("movimientos", dup_nuevo_id(x["crudo"]["movimientos"], 4, "dup_")))
base.escribir_meta(r, complejidad="media", descripcion="B05 con Payku fallida, monto '$72.000.000' como texto y 1 de cada 4 movimientos del banco repetido con otro id.",
    defectos=[d("fuente_fallida", "PK", None, "estado fallida por timeout"),
              d("formato_monto", "DEC", "monto_solicitado", "monto con '$' y puntos como texto"),
              d("doble_conteo", "BA", "movimientos[]", "~25 % de movimientos repetidos con id distinto: ingresos inflados")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "avisar Payku caída y la posible doble cuenta del banco; el monto debe leerse 72.000.000 o avisar"})

# 3: FA escondida + historia corta ERP + plazo negativo + kyc nulo (media)
r = base.copiar_base("B08", "G10", "d", 3, "fa-escondida-erp-corto-plazo-negativo")
alc = [f for f in base.FUENTES if f != "FA"]
base.recortar_meses(r["carpeta"], ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05"], fuentes=["ERP"])
dec(r, plazo_meses=-12)
base.mutar(r["carpeta"], "KYC", lambda x: x["crudo"].update(kyc_ok=None))
base.escribir_meta(r, complejidad="media", alcance=alc,
    descripcion="B08 sin FA en el alcance, ERP con solo 6 meses, plazo -12 y kyc_ok nulo.",
    defectos=[d("fuente_escondida", "FA", None, "FA fuera del alcance consentido"),
              d("historia_corta", "ERP", None, "ERP solo desde 2026-06"),
              d("valor_imposible", "DEC", "plazo_meses", "plazo de -12 meses"),
              d("tipo_invalido", "KYC", "kyc_ok", "kyc_ok null en vez de booleano")],
    esperado={"excepcion": None, "aviso": "bloquear", "nota": "plazo imposible: no calificar; además avisar falta de FA, historia corta y KYC sin resultado"})

# 4: documentos ERP duplicados con otro id + estado desconocido + moneda USD en banco + deuda 'n/a' (media)
r = base.copiar_base("B09", "G10", "d", 4, "erp-doble-estado-raro-usd-deuda-na")
base.mutar(r["carpeta"], "ERP", lambda x: x["crudo"].__setitem__("documentos", dup_nuevo_id(x["crudo"]["documentos"], 3, "DX")))
def estado_raro(x):
    for doc in x["crudo"]["documentos"][:20]:
        doc["estado"] = "pendiente_revision_zeta"
base.mutar(r["carpeta"], "ERP", estado_raro)
def usd(x):
    for m in x["crudo"]["movimientos"][::5]:
        m["currency"] = "USD"
base.mutar(r["carpeta"], "BA", usd)
dec(r, deuda_financiera="n/a")
base.escribir_meta(r, complejidad="media", descripcion="B09 con documentos ERP duplicados (mismo numero_fiscal), 20 documentos con estado desconocido, 1 de cada 5 movimientos del banco en USD y deuda_financiera 'n/a'.",
    defectos=[d("doble_conteo", "ERP", "documentos[]", "1 de cada 3 documentos repetido con otro id y el mismo numero_fiscal"),
              d("estado_desconocido", "ERP", "documentos[].estado", "20 documentos con estado 'pendiente_revision_zeta'"),
              d("moneda", "BA", "movimientos[].currency", "20 % de los movimientos en USD sin conversión"),
              d("tipo_invalido", "DEC", "deuda_financiera", "deuda como texto 'n/a'")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "avisar cada uno; no sumar USD como CLP ni la deuda como cero en silencio"})

# 5: ALTA, 5 defectos: KYC JSON inválido, BA fuera del alcance, hueco ERP, monto '12M', transacción Payku absurda
r = base.copiar_base("B10", "G10", "d", 5, "kyc-roto-ba-escondido-hueco-monto-12M-pk-absurdo")
base.escribir_texto(r["carpeta"], "KYC", '{"estado": "conectada", "crudo": {"kyc_ok": tr')
base.recortar_meses(r["carpeta"], ["2026-02", "2026-03"], fuentes=["ERP"])
dec(r, monto_solicitado="12M")
def absurdo(x):
    x["crudo"]["transacciones"][0]["amount"] = 9_000_000_000_000
base.mutar(r["carpeta"], "PK", absurdo)
alc = [f for f in base.FUENTES if f != "BA"]
base.escribir_meta(r, complejidad="alta", alcance=alc,
    descripcion="B10 (DSCR bajo) con KYC truncado (JSON inválido), banco fuera del alcance, ERP sin 2026-02 y 2026-03, monto '12M' y una transacción Payku de 9 billones.",
    defectos=[d("json_invalido", "KYC", None, "kyc.json truncado a mitad de valor"),
              d("fuente_escondida", "BA", None, "banco fuera del alcance consentido"),
              d("hueco_meses", "ERP", None, "faltan 2026-02 y 2026-03 en el ERP"),
              d("formato_monto", "DEC", "monto_solicitado", "monto '12M' abreviado como texto"),
              d("valor_implausible", "PK", "transacciones[0].amount", "una transacción de 9.000.000.000.000 CLP")],
    esperado={"excepcion": "JSONDecodeError", "aviso": "bloquear", "nota": "con KYC ilegible y banco escondido no se debe calificar; avisar los demás (el absurdo Payku no puede inflar ventas ni el monto leerse como 12 CLP)"})
