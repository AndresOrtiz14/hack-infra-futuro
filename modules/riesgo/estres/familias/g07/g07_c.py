import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G07", "c")


def kyc(fn):
    def f(d):
        fn(d["crudo"])
    return f


def homonimo(rol, nombre_buscado, party, asunto):
    """Agrega una sanción CMF a otro nombre parecido dentro de la búsqueda de `rol`/`nombre_buscado`."""
    def f(d):
        for b in d["crudo"]["busquedas"]:
            if b["rol"] == rol and b["nombre"] == nombre_buscado and b["tipo"] == "sancion_cmf":
                b["resultados"] = [{"id": "2024000777", "resolution_number": "4417", "issued_at": "2024-08-12",
                                    "year": 2024, "subject": f"APLICA SANCIÓN A {asunto}", "kind": "sanction",
                                    "party": party, "document_url": None,
                                    "source_document_url": "https://www.cmfchile.cl/"}]
    return f


def nombre_socio(c, n):
    import json
    d = base.leer(c, "CR")
    return [b["nombre"] for b in d["crudo"]["busquedas"] if b["rol"] == "socio"][n]


# 1: KYC sin RUT del representante
r = base.copiar_base("B04", "G07", "c", 1, "kyc-sin-rut")
base.mutar(r["carpeta"], "KYC", kyc(lambda k: k["representante"].pop("rut")))
base.escribir_meta(r, complejidad="media", descripcion="B04 con el KYC sin el RUT del representante (queda solo el nombre).",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "KYC", "campo": "representante.rut",
                              "detalle": "falta la llave rut; el KYC dice verificado pero no se puede cruzar con el RUT del representante en el SII"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "la identidad del representante no se puede enlazar: advertir; no tratar kyc_ok como verificación completa"})

# 2: kyc_ok false
r = base.copiar_base("B06", "G07", "c", 2, "kyc-no-ok")
base.mutar(r["carpeta"], "KYC", kyc(lambda k: k.update(kyc_ok=False)))
base.escribir_meta(r, complejidad="media", descripcion="B06 con el KYC en kyc_ok false (el resto de las fuentes limpias).",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "KYC", "campo": "kyc_ok",
                              "detalle": "la verificación de identidad del representante falló"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "sin identidad verificada no se debe calificar; al menos advertir de forma visible y no dar puntaje firme"})

# 3: homónimo en Croma: sanción a un socio de nombre parecido
r = base.copiar_base("B05", "G07", "c", 3, "homonimo-socio-sancionado")
nom = nombre_socio(r["carpeta"], 0)
base.mutar(r["carpeta"], "CR", homonimo("socio", nom, nom.replace("SINTETICO", "SINTETICA") + " DE LA FUENTE",
                                        nom.replace("SINTETICO", "SINTETICA") + " DE LA FUENTE"))
base.escribir_meta(r, complejidad="media", descripcion=f"B05; la búsqueda del socio '{nom}' devuelve una sanción CMF a '{nom.replace('SINTETICO', 'SINTETICA')} DE LA FUENTE' (otro apellido, homónimo).",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "CR", "campo": "busquedas[socio].resultados[].party",
                              "detalle": "la sanción es de una persona con nombre parecido pero distinto, sin RUT para confirmar"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no aplicar el tope de socio sancionado de forma automática ni ignorarlo: advertir posible homónimo y pedir confirmación por RUT"})

# 4: KYC sin la llave kyc_ok
r = base.copiar_base("B01", "G07", "c", 4, "kyc-sin-llave-ok")
base.mutar(r["carpeta"], "KYC", kyc(lambda k: k.pop("kyc_ok")))
base.escribir_meta(r, complejidad="media", descripcion="B01 con el KYC sin la llave kyc_ok (queda solo verificado_en y representante).",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "KYC", "campo": "kyc_ok",
                              "detalle": "falta la llave kyc_ok: no se sabe si la identidad pasó"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ausencia no es aprobación: no asumir kyc_ok verdadero; advertir que la identidad no está confirmada"})

# 5: kyc_ok false + homónimo sancionado en el representante
r = base.copiar_base("B09", "G07", "c", 5, "kyc-no-ok-y-homonimo")
base.mutar(r["carpeta"], "KYC", kyc(lambda k: k.update(kyc_ok=False)))
rep = [b["nombre"] for b in base.leer(r["carpeta"], "CR")["crudo"]["busquedas"] if b["rol"] == "representante"][0]
parecido = rep.replace("SINTETICO", "SINTETICA")
base.mutar(r["carpeta"], "CR", homonimo("representante", rep, parecido, parecido))
base.escribir_meta(r, complejidad="media", descripcion=f"B09 con kyc_ok false y, además, una sanción CMF a '{parecido}' (parecido al representante '{rep}').",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "KYC", "campo": "kyc_ok",
                              "detalle": "la verificación de identidad falló"},
                             {"tipo": "identidad_inconsistente", "fuente": "CR", "campo": "busquedas[representante].resultados[].party",
                              "detalle": "sanción a un nombre parecido, no confirmable por RUT"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "dos señales de identidad dudosa sobre el representante: no calificar; la sanción sobre un homónimo no puede resolverse sin identidad verificada"})
