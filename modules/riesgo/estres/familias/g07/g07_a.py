import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G07", "a")


def _pyme(c, rut):
    base.mutar(c, "pyme", lambda d: d.update(rut=rut))


def _fa(c, rut):
    base.mutar(c, "FA", lambda d: d["crudo"]["perfil"]["data"]["company"].update(rut=rut))


def _erp(c, rut):
    base.mutar(c, "ERP", lambda d: d["crudo"]["empresa"].update(id_fiscal=rut))


def _puntos(r):
    n, dv = r.split("-")
    return f"{int(n):,}".replace(",", ".") + "-" + dv


# 1: RUT de pyme.json distinto al de FA (almacén chico)
r = base.copiar_base("B01", "G07", "a", 1, "rut-pyme-distinto-fa")
_pyme(r["carpeta"], "76543210-3")
base.escribir_meta(r, complejidad="baja", descripcion="B01: pyme.json trae 76543210-3; FA y ERP siguen con el RUT original.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "pyme", "campo": "rut",
                              "detalle": "RUT de pyme.json distinto al de FA y ERP"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "el RUT declarado no coincide con la empresa de las fuentes; no calificar"})

# 2: RUT del ERP distinto al de pyme y FA (panadería)
r = base.copiar_base("B03", "G07", "a", 2, "rut-erp-distinto")
_erp(r["carpeta"], "77111222-K")
base.escribir_meta(r, complejidad="baja", descripcion="B03: el ERP declara id_fiscal 77111222-K; pyme y FA mantienen el original.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal",
                              "detalle": "RUT del ERP distinto al de pyme y FA"}],
                   esperado={"excepcion": None, "aviso": "bloquear",
                             "nota": "el ERP es de otra empresa; sus cifras no sirven para esta pyme"})

# 3: RUT con puntos en pyme.json (ferretería chica); es el mismo RUT
r = base.copiar_base("B04", "G07", "a", 3, "rut-con-puntos")
p = base.leer(r["carpeta"], "pyme")["rut"]
_pyme(r["carpeta"], _puntos(p))
base.escribir_meta(r, complejidad="baja", descripcion=f"B04: pyme.json con el RUT con puntos ({_puntos(p)}); es el mismo de las fuentes.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "pyme", "campo": "rut",
                              "detalle": "formato con puntos; misma identidad"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "el RUT debe normalizarse y comparar igual; no debe bloquear ni dar alerta falsa"})

# 4: RUT sin guion en pyme.json y en FA (restaurante); mismo RUT
r = base.copiar_base("B06", "G07", "a", 4, "rut-sin-guion")
p = base.leer(r["carpeta"], "pyme")["rut"]
_pyme(r["carpeta"], p.replace("-", ""))
_fa(r["carpeta"], p.replace("-", ""))
base.escribir_meta(r, complejidad="baja", descripcion=f"B06: pyme.json y FA con el RUT sin guion ({p.replace('-', '')}); el ERP lo trae con guion.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "varias", "campo": "rut",
                              "detalle": "RUT sin guion en pyme y FA; misma identidad"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "mismo RUT con otro formato: normalizar, no bloquear"})

# 5: DV en minúscula (servicios TI chica): RUT con DV K en todas las fuentes, 'k' en pyme y ERP
r = base.copiar_base("B07", "G07", "a", 5, "dv-minuscula")
c = r["carpeta"]
viejo = base.leer(c, "pyme")["rut"]
n0 = int(viejo.split("-")[0])
nuevo = next(f"{n}-K" for n in range(n0, n0 + 200) if base.dv(n) == "K")
for f in ["pyme", "FA", "ERP", "BA", "CR", "KYC", "DEC", "PK"]:
    ruta = os.path.join(c, {"pyme": "pyme", "FA": "fa", "ERP": "erp", "BA": "ba", "CR": "cr", "KYC": "kyc",
                            "DEC": "dec", "PK": "pk"}[f] + ".json")
    t = open(ruta, encoding="utf-8").read()
    open(ruta, "w", encoding="utf-8").write(t.replace(viejo, nuevo))
_pyme(c, nuevo.lower())
_erp(c, nuevo.lower())
base.escribir_meta(r, complejidad="baja", descripcion=f"B07 con el RUT {nuevo}: pyme.json y ERP con la K minúscula, FA con K mayúscula.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "varias", "campo": "rut",
                              "detalle": "dígito verificador K en minúscula en pyme y ERP; misma identidad"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "k y K son el mismo dígito: normalizar, no bloquear"})
