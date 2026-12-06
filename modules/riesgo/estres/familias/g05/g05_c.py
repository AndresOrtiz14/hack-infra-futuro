import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G05", "c")


def pend(d, cada=3):
    for i, m in enumerate(d["crudo"]["movimientos"]):
        if i % cada == 0:
            m["pending"] = True


def post_corte(d, ultimos=12):
    ps = d["crudo"]["pagos"]
    for i, p in enumerate(ps[-ultimos:]):
        p["fecha"] = "2027-0%d-15" % (1 + i % 6)


def sin_nf(d, cada=2, tipo=None):
    for i, x in enumerate(d["crudo"]["documentos"]):
        if i % cada == 0 and (tipo is None or x.get("tipo") == tipo):
            x["numero_fiscal"] = None


def sin_contraparte(d, cada=4, modo="huerfana"):
    for i, x in enumerate(d["crudo"]["documentos"]):
        if i % cada == 0:
            x["contraparte"] = "P-99999999" if modo == "huerfana" else None


# 1: un tercio de los movimientos del banco siguen pendientes (almacén chico)
r = base.copiar_base("B01", "G05", "c", 1, "banco-movimientos-pending")
base.mutar(r["carpeta"], "BA", pend)
base.escribir_meta(r, complejidad="media", descripcion="B01 con un tercio de los movimientos del banco en pending=true (no contabilizados).",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "BA", "campo": "movimientos[].pending",
                              "detalle": "33 % de los abonos y cargos están pendientes, no liquidados"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "los pendientes no son caja confirmada: excluirlos o avisar"})

# 2: pagos del ERP con fecha posterior al corte (ferretería chica)
r = base.copiar_base("B04", "G05", "c", 2, "erp-pagos-post-corte")
base.mutar(r["carpeta"], "ERP", post_corte)
base.escribir_meta(r, complejidad="media", descripcion="B04 con los últimos 12 pagos del ERP fechados en 2027, después del corte de nov-2026.",
                   defectos=[{"tipo": "fecha_fuera_de_corte", "fuente": "ERP", "campo": "pagos[].fecha",
                              "detalle": "12 pagos con fecha ene-jun 2027, posterior al corte"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "pagos futuros no pueden contar como caja ni como historia: ignorar y avisar"})

# 3: documentos sin numero_fiscal (servicios TI grande), solo de venta
r = base.copiar_base("B08", "G05", "c", 3, "erp-numero-fiscal-none")
base.mutar(r["carpeta"], "ERP", lambda d: sin_nf(d, 2, "venta"))
base.escribir_meta(r, complejidad="media", descripcion="B08 con numero_fiscal=None en la mitad de los documentos de venta del ERP.",
                   defectos=[{"tipo": "tipo_invalido", "fuente": "ERP", "campo": "documentos[].numero_fiscal",
                              "detalle": "la mitad de las facturas de venta no trae folio; no se pueden cruzar con el SII"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "sin folio no hay cruce ERP-SII: no debe fallar y conviene avisar"})

# 4: documentos sin contraparte (construcción): mitad huérfana, mitad None
r = base.copiar_base("B09", "G05", "c", 4, "erp-documentos-sin-contraparte")
base.mutar(r["carpeta"], "ERP", lambda d: sin_contraparte(d, 3, "huerfana"))
def sin_cp_none(d):
    for i, x in enumerate(d["crudo"]["documentos"]):
        if i % 7 == 1:
            x["contraparte"] = None


base.mutar(r["carpeta"], "ERP", sin_cp_none)
base.escribir_meta(r, complejidad="media", descripcion="B09 con un tercio de los documentos ERP apuntando a una contraparte inexistente y otros sin contraparte.",
                   defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "documentos[].contraparte",
                              "detalle": "contraparte P-99999999 no existe en contrapartes; otros documentos con contraparte None"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "la concentración de clientes y proveedores no se puede medir bien: no fallar y avisar"})

# 5: mezcla de basura en restaurante: pending + pagos post corte + folio None + sin contraparte
r = base.copiar_base("B06", "G05", "c", 5, "mezcla-pending-futuro-folio-huerfano")
c = r["carpeta"]
base.mutar(c, "BA", lambda d: pend(d, 4))
base.mutar(c, "ERP", lambda d: post_corte(d, 8))
base.mutar(c, "ERP", lambda d: sin_nf(d, 3))
base.mutar(c, "ERP", lambda d: sin_contraparte(d, 5, "huerfana"))
base.escribir_meta(r, complejidad="media", descripcion="B06 con banco pendiente, pagos ERP posteriores al corte, documentos sin folio y sin contraparte a la vez.",
                   defectos=[{"tipo": "estado_desconocido", "fuente": "BA", "campo": "movimientos[].pending", "detalle": "25 % pendientes"},
                             {"tipo": "fecha_fuera_de_corte", "fuente": "ERP", "campo": "pagos[].fecha", "detalle": "8 pagos en 2027"},
                             {"tipo": "tipo_invalido", "fuente": "ERP", "campo": "documentos[].numero_fiscal", "detalle": "un tercio sin folio"},
                             {"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "documentos[].contraparte", "detalle": "20 % con contraparte inexistente"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "varias fuentes de ruido a la vez: calificar solo con alerta visible, sin fallar"})
