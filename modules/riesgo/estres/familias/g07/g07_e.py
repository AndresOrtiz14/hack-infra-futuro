import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G07", "e")


def _partir(r):
    n, d = r.split("-")
    return n, d


def _sustituir(x, viejo, nuevo):
    """Reemplaza recursivamente el RUT `viejo` ('N-D') por `nuevo` en todas sus formas (con guion, solo N, rut_deudor/dv)."""
    n0, d0 = _partir(viejo)
    n1, d1 = _partir(nuevo)
    if isinstance(x, dict):
        if str(x.get("rut_deudor")) == n0:
            x["rut_deudor"], x["dv_deudor"] = n1, d1
        for k, v in list(x.items()):
            x[k] = _sustituir(v, viejo, nuevo)
        return x
    if isinstance(x, list):
        return [_sustituir(v, viejo, nuevo) for v in x]
    if x == viejo:
        return nuevo
    return x


def cambiar_rut(c, fuentes, viejo, nuevo):
    for f in fuentes:
        def fn(d):
            nuevo_d = _sustituir(d, viejo, nuevo)
            if nuevo_d is not d:
                d.update(nuevo_d)
        base.mutar(c, f, fn)


def rut_otro(viejo, salto):
    n = int(_partir(viejo)[0]) + salto
    return f"{n}-{base.dv(n)}"


def dv_malo(n):
    d = base.dv(n)
    return "7" if d != "7" else "3"


# 1: suplantación sutil: pyme.json, perfil de FA y ERP con un RUT nuevo (válido) y el mismo nombre; el resto de FA
# (resumen mensual, facturas) sigue con el RUT original, que es el que SII ve en las ventas.
r = base.copiar_base("B03", "G07", "e", 1, "mismo-nombre-rut-distinto-sii")
c = r["carpeta"]
viejo = base.leer(c, "pyme")["rut"]
nuevo = rut_otro(viejo, 4000)
base.mutar(c, "pyme", lambda d: d.update(rut=nuevo))
base.mutar(c, "FA", lambda d: d["crudo"]["perfil"]["data"]["company"].update(rut=nuevo))
base.mutar(c, "ERP", lambda d: d["crudo"]["empresa"].update(id_fiscal=nuevo))
base.escribir_meta(r, complejidad="alta",
                   descripcion=f"B03: la razón social es la misma, pero pyme.json, el perfil de FA y el ERP declaran el RUT {nuevo} (DV válido); las series del SII (resumen mensual, facturas de compra) siguen con {viejo}.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "varias", "campo": "rut",
                              "detalle": f"tres fuentes dicen {nuevo}; los datos tributarios del SII (rut del resumen y rut_deudor) dicen {viejo}; todo lo demás es coherente"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "las cifras del SII son de otro RUT que el declarado: posible suplantación; comparar el RUT de cada serie con el de la pyme y no calificar"})

# 2: ERP de un homónimo: mismo nombre y mismo RUT en pyme/FA, pero el ERP es de otro RUT (y de otra fecha de inicio).
r = base.copiar_base("B05", "G07", "e", 2, "erp-homonimo-otro-rut-otro-inicio")
c = r["carpeta"]
viejo = base.leer(c, "pyme")["rut"]
nuevo = rut_otro(viejo, 2500)
base.mutar(c, "ERP", lambda d: d["crudo"]["empresa"].update(id_fiscal=nuevo, inicio="2016-03-01"))
base.escribir_meta(r, complejidad="alta",
                   descripcion=f"B05: el ERP trae la misma razón social, pero id_fiscal {nuevo} (no {viejo}) e inicio de actividades 2016-03-01 (el SII dice 2018-05-01). Movimientos y documentos son coherentes con las ventas.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal",
                              "detalle": "RUT del ERP distinto, mismo nombre"},
                             {"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.inicio",
                              "detalle": "fecha de inicio de actividades distinta a la del SII"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "el ERP pertenece a otra empresa de igual nombre: dos desajustes de identidad; no calificar con esa fuente"})

# 3: el representante del KYC trae un RUT distinto al del representante en FA, con el mismo nombre.
r = base.copiar_base("B08", "G07", "e", 3, "kyc-representante-otro-rut")
c = r["carpeta"]
rep = base.leer(c, "KYC")["crudo"]["representante"]
nuevo = rut_otro(rep["rut"], 777)
base.mutar(c, "KYC", lambda d: d["crudo"]["representante"].update(rut=nuevo))
base.escribir_meta(r, complejidad="alta",
                   descripcion=f"B08: KYC con kyc_ok true y el mismo nombre del representante ('{rep['nombre']}'), pero con el RUT {nuevo} en vez de {rep['rut']} (el de FA).",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "KYC", "campo": "representante.rut",
                              "detalle": "la persona verificada por KYC no coincide por RUT con el representante legal inscrito en el SII, aunque el nombre sí"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "kyc_ok true no basta: el RUT verificado no es el del representante; advertir que la identidad no está enlazada y pedir revisión"})

# 4: RUT inventado: el mismo RUT con DV inválido en pyme, FA y ERP (todo coherente entre fuentes).
r = base.copiar_base("B02", "G07", "e", 4, "rut-coherente-dv-invalido")
c = r["carpeta"]
viejo = base.leer(c, "pyme")["rut"]
n0 = int(_partir(viejo)[0])
nuevo = f"{n0}-{dv_malo(n0)}"
cambiar_rut(c, ["pyme", "FA", "ERP"], viejo, nuevo)
base.escribir_meta(r, complejidad="alta",
                   descripcion=f"B02: pyme, FA y ERP concuerdan en el RUT {nuevo}, cuyo dígito verificador no corresponde (el correcto es {base.dv(n0)}); no hay discrepancias entre fuentes.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "varias", "campo": "rut",
                              "detalle": f"RUT {nuevo} con DV inválido (módulo 11) repetido de forma coherente en pyme, FA y ERP"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "la coherencia entre fuentes no valida el RUT: debe verificarse el DV; advertir identidad dudosa"})

# 5: alta combinada: pyme/FA con RUT nuevo y nombre casi igual en FA; ERP con otro RUT; KYC con el RUT de la empresa como representante.
r = base.copiar_base("B09", "G07", "e", 5, "suplantacion-triple-nombre-casi-igual")
c = r["carpeta"]
viejo = base.leer(c, "pyme")["rut"]
r1 = rut_otro(viejo, 3100)
r2 = rut_otro(viejo, -1900)
base.mutar(c, "pyme", lambda d: d.update(rut=r1))
base.mutar(c, "FA", lambda d: d["crudo"]["perfil"]["data"]["company"].update(rut=r1, business_name="CONSTRUCCIONES SPA"))
base.mutar(c, "ERP", lambda d: d["crudo"]["empresa"].update(id_fiscal=r2))
base.mutar(c, "KYC", lambda d: d["crudo"]["representante"].update(rut=r1))
base.escribir_meta(r, complejidad="alta",
                   descripcion=f"B09: pyme y perfil de FA con RUT {r1} (FA con razón social 'CONSTRUCCIONES SPA' en vez de 'CONSTRUCCION SPA'); ERP con RUT {r2}; KYC con el RUT de la empresa ({r1}) como RUT del representante; las series del SII siguen con {viejo}.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "pyme", "campo": "rut",
                              "detalle": f"RUT {r1} distinto al de las series del SII ({viejo})"},
                             {"tipo": "identidad_inconsistente", "fuente": "FA", "campo": "perfil.company.business_name",
                              "detalle": "razón social casi idéntica pero distinta"},
                             {"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal",
                              "detalle": f"RUT del ERP ({r2}) distinto al de pyme y FA"},
                             {"tipo": "identidad_inconsistente", "fuente": "KYC", "campo": "representante.rut",
                              "detalle": "el representante tiene el mismo RUT que la empresa (persona natural con RUT de sociedad)"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "identidad inconsistente en cuatro fuentes con datos por lo demás coherentes: suplantación probable; no calificar"})
