import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G10", "c")


def miles(n):  # 1234567 -> '1.234.567'
    return f"{int(n):,}".replace(",", ".")


# 1: PK fallida (timeout) + ERP fuera del alcance + DEC sin monto (panadería). La caída de PK tapa que ERP no se consultó.
r = base.copiar_base("B03", "G10", "c", 1, "pk-caida-erp-escondido-dec-sin-monto")
c = r["carpeta"]
base.poner_estado(c, "PK", "fallida", "timeout", vaciar=True)
def f1(d):
    d["crudo"]["monto_solicitado"] = None
base.mutar(c, "DEC", f1)
base.escribir_meta(r, complejidad="media",
    descripcion="B03 con Payku fallida por timeout, el ERP sacado del alcance consentido y la declaración sin monto solicitado. Que falte Payku llama la atención; las otras dos pasan desapercibidas.",
    alcance=["DEC", "KYC", "PK", "FA", "CR", "BA"],
    defectos=[{"tipo": "fuente_fallida", "fuente": "PK", "campo": None, "detalle": "Payku fallida por timeout, crudo vacío"},
              {"tipo": "fuente_escondida", "fuente": "ERP", "campo": None, "detalle": "ERP fuera del alcance consentido"},
              {"tipo": "sin_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "monto_solicitado None"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin monto no hay qué calificar; el aviso debe nombrar las tres faltas, no solo la fuente caída (PK)"})

# 2: BA con montos en texto con puntos + hueco de 3 meses en BA + FA sin socios (ferretería grande)
r = base.copiar_base("B05", "G10", "c", 2, "ba-monto-texto-hueco-fa-sin-socios")
c = r["carpeta"]
def f2(d):
    for m in d["crudo"]["movimientos"]:
        m["amount"] = miles(m["amount"]) if m["amount"] >= 0 else "-" + miles(-m["amount"])
base.mutar(c, "BA", f2)
# el recorte compara por fecha, no por monto, así que se puede hacer después del formato
base.recortar_meses(c, ["2026-03", "2026-04", "2026-05"], fuentes=["BA"])
def f2f(d):
    d["crudo"]["socios"]["data"]["Socios"] = []
    d["partes"]["socios"] = "vacia"
base.mutar(c, "FA", f2f)
base.escribir_meta(r, complejidad="media",
    descripcion="B05 con todos los montos del banco como texto '1.234.567', un hueco de 3 meses (mar-may 2026) en el banco y la lista de socios del SII vacía. El formato de texto puede hacer que el banco se descarte entero y así el hueco ni se note.",
    defectos=[{"tipo": "formato_monto", "fuente": "BA", "campo": "movimientos[].amount", "detalle": "montos como texto con puntos de miles"},
              {"tipo": "hueco_meses", "fuente": "BA", "campo": "movimientos", "detalle": "faltan 2026-03, 2026-04 y 2026-05"},
              {"tipo": "parte_vacia", "fuente": "FA", "campo": "socios", "detalle": "Socios vacío en una empresa con socios"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "no debe leer '1.234.567' como 1,234567 ni descartar el banco sin avisar; avisar el formato, el hueco y que no se revisaron socios"})

# 3: ventanas desalineadas (PK sin primeros 5 meses) + ERP con movimientos duplicados + CR sin consultar (TI grande)
r = base.copiar_base("B08", "G10", "c", 3, "pk-ventana-erp-duplicados-cr-sin-consultar")
c = r["carpeta"]
base.recortar_meses(c, ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03"], fuentes=["PK"])
def f3e(d):
    mv = d["crudo"]["movimientos"]
    d["crudo"]["movimientos"] = mv + [dict(x) for x in mv[::2]]
base.mutar(c, "ERP", f3e)
def f3c(d):
    for b in d["crudo"]["busquedas"]:
        b["estado"] = "no_consultada"
        b["resultados"] = None
base.mutar(c, "CR", f3c)
base.escribir_meta(r, complejidad="media",
    descripcion="B08 con Payku que parte 5 meses después que las demás fuentes, la mitad de los movimientos del ERP repetidos y todas las búsquedas de Croma sin consultar. Los duplicados inflan el flujo y tapan que Payku es más corto.",
    defectos=[{"tipo": "ventana_desalineada", "fuente": "PK", "campo": "transacciones", "detalle": "Payku empieza en 2026-04, el resto en 2025-11"},
              {"tipo": "duplicado", "fuente": "ERP", "campo": "movimientos", "detalle": "uno de cada dos movimientos repetido"},
              {"tipo": "parte_vacia", "fuente": "CR", "campo": "busquedas", "detalle": "todas las búsquedas no consultadas, sin resultados"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "avisar duplicados en el ERP (flujo inflado), ventana distinta en Payku y que 'sin sanciones' no se puede afirmar si Croma no se consultó"})

# 4: DEC con monto y plazo en texto + KYC ausente + FA con todas las partes vacías (B10, DSCR bajo)
r = base.copiar_base("B10", "G10", "c", 4, "dec-texto-kyc-ausente-fa-vacia")
c = r["carpeta"]
def f4(d):
    cr = d["crudo"]
    cr["monto_solicitado"] = miles(cr["monto_solicitado"])
    cr["plazo_meses"] = f"{cr['plazo_meses']} meses"
base.mutar(c, "DEC", f4)
base.borrar_fuente(c, "KYC")
def f4f(d):
    cr = d["crudo"]
    for k in ("socios", "representantes", "tgr_deuda", "tgr_convenios", "resumen_mensual"):
        if k in cr:
            cr[k] = {"status": "ok", "code": 200, "data": None, "message": "sin datos"}
        d["partes"][k] = "vacia"
base.mutar(c, "FA", f4f)
base.escribir_meta(r, complejidad="media",
    descripcion="B10 (DSCR bajo) con monto en texto con puntos y plazo '12 meses', KYC ausente y el SII conectado pero con socios, representantes, deuda TGR y resumen mensual vacíos. El texto del monto parece el único problema.",
    defectos=[{"tipo": "formato_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "monto como texto con puntos"},
              {"tipo": "tipo_invalido", "fuente": "DEC", "campo": "plazo_meses", "detalle": "plazo '12 meses' como texto"},
              {"tipo": "fuente_ausente", "fuente": "KYC", "campo": None, "detalle": "kyc.json borrado (fallida sin_fixture)"},
              {"tipo": "parte_vacia", "fuente": "FA", "campo": "socios/representantes/tgr/resumen_mensual", "detalle": "SII conectado con partes clave vacías"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin KYC no se califica; no debe asumir monto=0 ni plazo por defecto sin avisar, ni tratar el SII vacío como 'sin deudas con TGR'"})

# 5: nullify como texto en PK + hueco de 2 meses en ERP + consentimiento sin aceptado_en (almacén chico)
r = base.copiar_base("B01", "G10", "c", 5, "pk-nullify-texto-erp-hueco-consent-sin-fecha")
c = r["carpeta"]
def f5(d):
    for i, t in enumerate(d["crudo"]["transacciones"]):
        t["nullify"] = "true" if i % 9 == 4 else "false"
base.mutar(c, "PK", f5)
base.recortar_meses(c, ["2026-06", "2026-07"], fuentes=["ERP"])
base.escribir_meta(r, complejidad="media",
    descripcion="B01 con nullify de Payku como texto ('false' es verdadero en Python, anularía todo), un hueco de 2 meses en el ERP y un consentimiento sin aceptado_en. Si el consentimiento es inválido, lo demás ni se debería procesar.",
    consentimiento={"alcance": base.FUENTES},
    defectos=[{"tipo": "consentimiento", "fuente": "consentimiento", "campo": "aceptado_en", "detalle": "consentimiento sin fecha de aceptación"},
              {"tipo": "tipo_invalido", "fuente": "PK", "campo": "transacciones[].nullify", "detalle": "booleano como texto 'true'/'false'"},
              {"tipo": "hueco_meses", "fuente": "ERP", "campo": "documentos/pagos/movimientos", "detalle": "faltan 2026-06 y 2026-07"}],
    esperado={"excepcion": "SinConsentimiento", "aviso": "bloquear",
              "nota": "sin aceptado_en no hay consentimiento válido: bloquear antes de leer datos; los otros dos defectos no deben ocultar eso"})
