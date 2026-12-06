import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G04", "b")


def recorrer(x, clave, fn):
    """Aplica fn al valor de toda llave `clave` en cualquier parte del JSON."""
    if isinstance(x, dict):
        for k, v in x.items():
            if k == clave:
                x[k] = fn(v)
            else:
                recorrer(v, clave, fn)
    elif isinstance(x, list):
        for v in x:
            recorrer(v, clave, fn)


# 1: plazo_meses como texto (panadería)
r = base.copiar_base("B03", "G04", "b", 1, "plazo-texto")
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].update(plazo_meses="24 meses"))
base.escribir_meta(r, complejidad="baja", descripcion="B03 con plazo_meses = '24 meses' (texto) en la declaración.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "DEC", "campo": "plazo_meses",
                              "detalle": "el plazo viene como '24 meses' en vez de 24"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no debe caer ni usar un plazo basura; leer 24 o avisar que el plazo no se pudo leer"})

# 2: kyc_ok como texto "true" (restaurante)
r = base.copiar_base("B06", "G04", "b", 2, "kyc-texto")
base.mutar(r["carpeta"], "KYC", lambda d: d["crudo"].update(kyc_ok="true"))
base.escribir_meta(r, complejidad="baja", descripcion="B06 con kyc_ok = 'true' (texto) en vez de booleano.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "KYC", "campo": "kyc_ok",
                              "detalle": "kyc_ok llega como el texto 'true'"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "el dato es legítimo (verificación aprobada); no debe tratarse como KYC fallido"})

# 3: vigente True (booleano) en los socios del SII (ferretería chica)
r = base.copiar_base("B04", "G04", "b", 3, "socios-vigente-bool")
base.mutar(r["carpeta"], "FA", lambda d: recorrer(d["crudo"].get("socios"), "vigente", lambda v: True))
base.escribir_meta(r, complejidad="baja", descripcion="B04 con vigente = True (booleano) en los socios del SII, que normalmente trae '1'.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "FA", "campo": "socios.vigente",
                              "detalle": "vigente True en vez de '1'"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "los socios siguen vigentes; no deben descartarse ni perder la revisión de sanciones"})

# 4: has_tgr_agreement "false" como texto, con deuda TGR real (referencia propia)
ref = base.nueva_referencia("G04", "b", 6, "ref-tgr", rubro="almacen", ventas=8_000_000, tgr_deuda=900_000,
                            monto_rel=1.0)
r = base.copiar_referencia(ref, 4, "tgr-convenio-texto")
base.mutar(r["carpeta"], "FA", lambda d: recorrer(d["crudo"].get("tgr_deuda"), "has_tgr_agreement",
                                                  lambda v: "false" if v is False else v))
base.escribir_meta(r, complejidad="baja", descripcion="Almacén con deuda TGR de 900.000 sin convenio; has_tgr_agreement llega como el texto 'false' (que en Python es verdadero).",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "FA", "campo": "has_tgr_agreement",
                              "detalle": "'false' como texto: un if lo leería como convenio vigente y taparía la deuda"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "la deuda TGR sin convenio no debe desaparecer por el texto 'false'"})

# 5: tipo "Venta" con mayúscula en los documentos del ERP (servicios TI chica)
r = base.copiar_base("B07", "G04", "b", 5, "erp-tipo-mayuscula")
def _tipo(d):
    for doc in d["crudo"]["documentos"]:
        if doc.get("tipo") == "venta":
            doc["tipo"] = "Venta"
base.mutar(r["carpeta"], "ERP", _tipo)
base.escribir_meta(r, complejidad="baja", descripcion="B07 con tipo = 'Venta' (mayúscula) en todos los documentos de venta del ERP.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "ERP", "campo": "documentos.tipo",
                              "detalle": "'Venta' en vez de 'venta': un filtro exacto dejaría el ERP sin ventas"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "las ventas del ERP no deben quedar en cero en silencio; normalizar o avisar"})
