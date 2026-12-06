import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G02", "e")

FA_PARTES = ["perfil", "socios", "representantes", "resumen_mensual", "tgr_deuda", "docs_venta"]


def d(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


# 1: ERP y Payku fallidas a la vez, con partes que dicen "conectada" y crudo con datos
r = base.copiar_base("B01", "G02", "e", 1, "erp-pk-fallidas-partes-ok")
c = r["carpeta"]
for f, m in (("ERP", "timeout"), ("PK", "http_500")):
    base.mutar(c, f, lambda x, m=m: x.update(estado="fallida", motivo=m,
                                              partes={"documentos": "conectada", "transacciones": "conectada"}))
base.escribir_meta(r, complejidad="alta",
    descripcion="B01 con ERP y Payku en estado fallida (timeout, http_500) pero con partes marcadas conectada y el crudo todavía lleno.",
    defectos=[d("fuente_fallida", "ERP", "estado", "fallida/timeout con partes conectada y crudo con datos"),
              d("fuente_fallida", "PK", "estado", "fallida/http_500 con partes conectada y crudo con datos")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "el estado manda sobre las partes y el crudo: no usar datos de una fuente fallida; avisar que caen ERP y Payku"})

# 2: banco fallido + Payku vacía + FA conectada con partes todas vacías
r = base.copiar_base("B03", "G02", "e", 2, "ba-fallida-pk-vacia-fa-partes-vacias")
c = r["carpeta"]
base.poner_estado(c, "BA", "fallida", "credenciales", vaciar=True)
base.mutar(c, "BA", lambda x: x.update(partes={"movimientos": "conectada", "cuentas": "conectada"}))
base.poner_estado(c, "PK", "vacia", "sin_transacciones", vaciar=True)
base.mutar(c, "FA", lambda x: x.update(partes={p: "vacia" for p in FA_PARTES}))
base.escribir_meta(r, complejidad="alta",
    descripcion="B03 con banco fallida (partes conectada), Payku vacia y FA conectada con las partes declaradas vacia aunque el crudo trae datos.",
    defectos=[d("fuente_fallida", "BA", "estado", "fallida/credenciales con partes conectada"),
              d("fuente_vacia", "PK", None, "estado vacia, crudo {}"),
              d("parte_vacia", "FA", "partes", "partes perfil, socios, representantes, resumen_mensual, tgr_deuda y docs_venta en vacia con crudo lleno")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "tres fuentes degradadas a la vez y una contradicción en FA: avisar cada una; el cruce de caja queda sin banco ni Payku"})

# 3: ERP y Payku conectadas con crudo null
r = base.copiar_base("B04", "G02", "e", 3, "erp-pk-conectada-crudo-null")
c = r["carpeta"]
base.mutar(c, "ERP", lambda x: x.update(crudo=None))
base.mutar(c, "PK", lambda x: x.update(crudo=None))
base.escribir_meta(r, complejidad="alta",
    descripcion="B04 con ERP y Payku en estado conectada pero con crudo null.",
    defectos=[d("fuente_vacia", "ERP", "crudo", "estado conectada con crudo null"),
              d("fuente_vacia", "PK", "crudo", "estado conectada con crudo null")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "conectada con null equivale a fuente vacía: no debe fallar ni calificar como si hubiera datos; avisar. Si el modelo lanza, es hallazgo"})

# 4: FA conectada con crudo null + Croma fallida + ERP vacía con partes llenas
r = base.copiar_base("B06", "G02", "e", 4, "fa-crudo-null-cr-fallida-erp-vacia")
c = r["carpeta"]
base.mutar(c, "FA", lambda x: x.update(crudo=None))
base.poner_estado(c, "CR", "fallida", "sin_fixture", vaciar=True)
base.mutar(c, "CR", lambda x: x.update(partes={"razon_social:sancion_cmf": "conectada", "socio:sentencia_civil": "conectada"}))
base.poner_estado(c, "ERP", "vacia", "sin_documentos", vaciar=True)
base.mutar(c, "ERP", lambda x: x.update(partes={"documentos": "conectada", "pagos": "conectada"}))
base.escribir_meta(r, complejidad="alta",
    descripcion="B06 con FA conectada y crudo null, Croma fallida con partes conectada, y ERP vacia con partes conectada.",
    defectos=[d("fuente_vacia", "FA", "crudo", "estado conectada con crudo null"),
              d("fuente_fallida", "CR", "estado", "fallida/sin_fixture con partes conectada"),
              d("fuente_vacia", "ERP", "partes", "estado vacia con partes documentos y pagos en conectada")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "sin SII, sin ERP y sin Croma: no se puede descartar sanciones ni verificar ventas; avisar las tres; no dar por limpio el antecedente de Croma"})

# 5: casi todo caído: ERP, PK, BA, CR fallidas y FA vacía con partes inconsistentes; solo quedan DEC y KYC
r = base.copiar_base("B07", "G02", "e", 5, "cinco-fuentes-caidas")
c = r["carpeta"]
for f, m in (("ERP", "timeout"), ("PK", "http_500"), ("BA", "credenciales"), ("CR", "timeout")):
    base.mutar(c, f, lambda x, m=m: x.update(estado="fallida", motivo=m, partes={"parcial": "conectada"}))
base.mutar(c, "FA", lambda x: x.update(estado="vacia", motivo="sin_datos", crudo=None,
                                       partes={p: "conectada" for p in FA_PARTES}))
base.escribir_meta(r, complejidad="alta",
    descripcion="B07 con ERP, Payku, banco y Croma fallidas y FA vacia con crudo null y partes conectada; solo DEC y KYC quedan con datos.",
    defectos=[d("fuente_fallida", "varias", "estado", "ERP timeout, PK http_500, BA credenciales, CR timeout, con partes conectada"),
              d("fuente_vacia", "FA", "crudo", "estado vacia, crudo null, partes todas conectada")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "no queda ninguna fuente de flujo ni de ventas: no se debe calificar; solo hay lo declarado"})
