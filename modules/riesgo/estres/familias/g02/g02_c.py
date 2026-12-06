import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G02", "c")

VACIO = {"status": "success", "code": 1, "data": {}, "message": "Ejecución correcta"}


def fa_vaciar(c, partes, crudo_vacio=True):
    """Marca partes de FA como vacia; opcionalmente deja su crudo sin datos."""
    def fn(d):
        for p in partes:
            d["partes"][p] = "vacia"
            if crudo_vacio:
                d["crudo"][p] = {"status": "success", "code": 1, "data": {}, "message": "Ejecución correcta"}
    base.mutar(c, "FA", fn)


def cr_no_consultar(c, roles=None, tipos=None, motivo="timeout"):
    def fn(d):
        for b in d["crudo"]["busquedas"]:
            if (roles is None or b["rol"] in roles) and (tipos is None or b["tipo"] in tipos):
                b["estado"] = "no_consultada"
                b["motivo"] = motivo
                b["resultados"] = []
                k = f'{b["rol"]}:{b["tipo"]}'
                if k in d["partes"]:
                    d["partes"][k] = "fallida"
    base.mutar(c, "CR", fn)


def defecto(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


# 1: FA conectada con socios y representantes vacíos
r = base.copiar_base("B03", "G02", "c", 1, "fa-socios-representantes-vacios")
fa_vaciar(r["carpeta"], ["socios", "representantes"])
base.escribir_meta(r, complejidad="media",
    descripcion="B03 con FA conectada pero las partes socios y representantes vacías (sin datos).",
    defectos=[defecto("parte_vacia", "FA", "socios", "socios vacío con la fuente conectada"),
              defecto("parte_vacia", "FA", "representantes", "representantes vacío con la fuente conectada")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "sin socios ni representantes no se puede cruzar con Croma ni con KYC; calificar con alerta de que la verificación de personas quedó incompleta"})

# 2: FA con resumen_mensual y tgr_deuda vacíos (las ventas SII desaparecen)
r = base.copiar_base("B06", "G02", "c", 2, "fa-resumen-mensual-y-tgr-vacios")
fa_vaciar(r["carpeta"], ["resumen_mensual", "tgr_deuda"])
base.escribir_meta(r, complejidad="media",
    descripcion="B06 con FA conectada, pero resumen_mensual y tgr_deuda vacíos: no hay ventas SII ni se sabe si hay deuda con la TGR.",
    defectos=[defecto("parte_vacia", "FA", "resumen_mensual", "resumen mensual de ventas y compras vacío"),
              defecto("parte_vacia", "FA", "tgr_deuda", "deuda TGR vacía: no se distingue 'sin deuda' de 'no se pudo leer'")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "sin resumen mensual no hay ventas del SII para cruzar con ERP y banco; no debe leerse como ventas cero ni como 'sin deuda TGR'; alerta fuerte"})

# 3: FA conectada con partes: {} (sin detalle por parte) y crudo intacto
r = base.copiar_base("B01", "G02", "c", 3, "fa-conectada-partes-vacio")
base.mutar(r["carpeta"], "FA", lambda d: d.update(partes={}))
base.escribir_meta(r, complejidad="media",
    descripcion="B01 con FA conectada y partes: {} (el estado por parte no viene), crudo completo.",
    defectos=[defecto("parte_vacia", "FA", "partes", "el diccionario de partes llega vacío aunque el crudo está completo")],
    esperado={"excepcion": None, "aviso": "informar", "nota": "los datos están completos; la falta de detalle por parte no debe bajar el puntaje ni romper; a lo más un informe de que no se pudo confirmar el estado por parte"})

# 4: CR con búsquedas de socios no consultadas, con socio sancionado en la realidad
ref = base.nueva_referencia("G02", "c", 6, "ref-socio-sancionado", rubro="almacen", ventas=8_000_000,
                            socio_sancionado=True, cuota_rel=0.03, monto_rel=1.0)
r = base.copiar_referencia(ref, 4, "cr-socios-no-consultados")
cr_no_consultar(r["carpeta"], roles=["socio", "representante"])
base.escribir_meta(r, complejidad="media",
    descripcion="Pyme con un socio sancionado por la CMF; las búsquedas de Croma de socios y representante quedan 'no_consultada' (timeout), así que la sanción no aparece.",
    defectos=[defecto("fuente_fallida", "CR", "busquedas", "búsquedas de socio y representante no consultadas, con CR todavía 'conectada'")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "no consultar no es 'sin hallazgos': hay que avisar que socios y representante no se verificaron en Croma; calificar con alerta, nunca como limpio"})

# 5: CR sin consultar sentencias de la razón social + FA sin boletas ni docs de venta de la mitad
r = base.copiar_base("B09", "G02", "c", 5, "cr-sentencias-no-consultadas-y-fa-boletas-vacias")
cr_no_consultar(r["carpeta"], roles=["razon_social"], tipos=["sentencia_civil", "sentencia_laboral", "cobranza_laboral"], motivo="http_500")
fa_vaciar(r["carpeta"], ["docs_compra", "clientes", "proveedores"])
base.escribir_meta(r, complejidad="media",
    descripcion="B09 con Croma sin consultar sentencias y cobranza de la razón social, y FA con docs_compra, clientes y proveedores vacíos (concentración de clientes y compras inobservables).",
    defectos=[defecto("fuente_fallida", "CR", "busquedas", "3 búsquedas de la razón social no consultadas (http_500)"),
              defecto("parte_vacia", "FA", "docs_compra", "facturas de compra vacías"),
              defecto("parte_vacia", "FA", "clientes", "clientes vacío"),
              defecto("parte_vacia", "FA", "proveedores", "proveedores vacío")],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "faltan juicios y cobranza (no equivale a 'sin juicios') y compras, clientes y proveedores; alerta de cobertura parcial en dos fuentes"})
