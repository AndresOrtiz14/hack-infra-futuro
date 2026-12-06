import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
import copy
base.limpiar("G05", "a")


def duplica(lista, cada):
    """Devuelve la lista con cada `cada`-ésimo elemento repetido justo después (copia profunda)."""
    out = []
    for i, x in enumerate(lista):
        out.append(x)
        if i % cada == 0:
            out.append(copy.deepcopy(x))
    return out


# 1: transacciones Payku duplicadas (restaurante): cada 2ª repetida con el mismo id
r = base.copiar_base("B06", "G05", "a", 1, "pk-transacciones-duplicadas")
base.mutar(r["carpeta"], "PK", lambda d: d["crudo"].__setitem__("transacciones", duplica(d["crudo"]["transacciones"], 2)))
base.escribir_meta(r, complejidad="baja", descripcion="B06 con una de cada 2 transacciones Payku repetida (mismo id) pegada a la original.",
                   defectos=[{"tipo": "duplicado", "fuente": "PK", "campo": "transacciones[].id",
                              "detalle": "50 % de las transacciones aparece dos veces con el mismo id"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "las ventas Payku quedarían infladas ~50 %: deduplicar por id o avisar"})

# 2: documentos ERP duplicados (panadería)
r = base.copiar_base("B03", "G05", "a", 2, "erp-documentos-duplicados")
base.mutar(r["carpeta"], "ERP", lambda d: d["crudo"].__setitem__("documentos", duplica(d["crudo"]["documentos"], 3)))
base.escribir_meta(r, complejidad="baja", descripcion="B03 con un documento ERP de cada 3 repetido (mismo id y numero_fiscal).",
                   defectos=[{"tipo": "duplicado", "fuente": "ERP", "campo": "documentos[].id",
                              "detalle": "un tercio de los documentos repetido con el mismo id"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "compras y ventas del ERP infladas: deduplicar por id o avisar"})

# 3: movimientos de banco duplicados (almacén chico)
r = base.copiar_base("B01", "G05", "a", 3, "banco-movimientos-duplicados")
base.mutar(r["carpeta"], "BA", lambda d: d["crudo"].__setitem__("movimientos", duplica(d["crudo"]["movimientos"], 2)))
base.escribir_meta(r, complejidad="baja", descripcion="B01 con la mitad de los movimientos del banco repetidos (mismo id).",
                   defectos=[{"tipo": "duplicado", "fuente": "BA", "campo": "movimientos[].id",
                              "detalle": "la mitad de los movimientos aparece dos veces con el mismo id"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "abonos y cargos inflados: deduplicar por id o avisar"})


# 4: filas SII duplicadas (ferretería chica): resumen_mensual con todas las filas repetidas
def sii_dup(d):
    f = d["crudo"]["resumen_mensual"]["data"]["data"]
    d["crudo"]["resumen_mensual"]["data"]["data"] = f + copy.deepcopy(f)


r = base.copiar_base("B04", "G05", "a", 4, "sii-filas-duplicadas")
base.mutar(r["carpeta"], "FA", sii_dup)
base.escribir_meta(r, complejidad="baja", descripcion="B04 con todas las filas del resumen mensual del SII (ventas y compras) repetidas.",
                   defectos=[{"tipo": "duplicado", "fuente": "FA", "campo": "resumen_mensual.data.data",
                              "detalle": "cada fila periodo-operación aparece dos veces"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "ventas declaradas al doble: no sumar periodo-operación repetidos"})


# 5: boletas duplicadas (servicios TI chica): el registro mensual de boletas repetido
def bol_dup(d):
    for k, v in d["crudo"].items():
        if k.startswith("boletas_") and isinstance(v, dict) and isinstance(v.get("data"), list):
            v["data"] = v["data"] + copy.deepcopy(v["data"])


r = base.copiar_base("B07", "G05", "a", 5, "boletas-duplicadas")
base.mutar(r["carpeta"], "FA", bol_dup)
base.escribir_meta(r, complejidad="baja", descripcion="B07 con el registro mensual de boletas del SII repetido en cada mes.",
                   defectos=[{"tipo": "duplicado", "fuente": "FA", "campo": "boletas_AAAAMM.data",
                              "detalle": "la fila de boletas de cada mes aparece dos veces"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "las boletas se contarían dos veces: deduplicar o avisar"})
