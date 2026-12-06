import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G02", "d")

ADV = lambda nota: {"excepcion": None, "aviso": "advertir", "nota": nota}

# 1 · BA truncado a mitad de historia (media)
r = base.copiar_base("B04", "G02", "d", 1, "banco-truncado")
c = r["carpeta"]
def trunc(d):
    d["crudo"]["truncado"] = True
    d["crudo"]["movimientos"] = [m for m in d["crudo"]["movimientos"] if m["post_date"][:7] < "2026-05"]
    d["periodo"]["hasta"] = "2026-04-30"
base.mutar(c, "BA", trunc)
base.escribir_meta(r, complejidad="media",
    descripcion="B04 con banco truncado (truncado=true): solo movimientos hasta abril 2026, el resto de las fuentes llega a noviembre.",
    defectos=[{"tipo": "historia_corta", "fuente": "BA", "campo": "truncado",
               "detalle": "truncado=true; movimientos solo hasta 2026-04, periodo.hasta 2026-04-30"}],
    esperado=ADV("el banco quedó incompleto: avisar que el flujo bancario cubre solo 6 de 13 meses y no usarlo como historia completa"))

# 2 · PK sin conciliaciones (media)
r = base.copiar_base("B03", "G02", "d", 2, "payku-sin-conciliaciones")
base.mutar(r["carpeta"], "PK", lambda d: d["crudo"].__setitem__("conciliaciones", []))
base.escribir_meta(r, complejidad="media",
    descripcion="B03 con Payku conectada y transacciones, pero la lista de conciliaciones vacía (no hay depósitos que cruzar con el banco).",
    defectos=[{"tipo": "parte_vacia", "fuente": "PK", "campo": "conciliaciones",
               "detalle": "conciliaciones=[] con transacciones presentes"}],
    esperado=ADV("Payku sin conciliaciones: avisar que no se puede verificar el depósito de las ventas Payku contra el banco"))

# 3 · FA con perfil vacío (media)
r = base.copiar_base("B07", "G02", "d", 3, "fa-perfil-vacio")
def perfil_vacio(d):
    d["crudo"]["perfil"] = {}
    d["partes"]["perfil"] = "vacia"
base.mutar(r["carpeta"], "FA", perfil_vacio)
base.escribir_meta(r, complejidad="media",
    descripcion="B07 con Fuente Abierta conectada pero el perfil vacío (sin razón social, RUT ni inicio de actividades); el resto de las partes intactas.",
    defectos=[{"tipo": "parte_vacia", "fuente": "FA", "campo": "perfil",
               "detalle": "perfil={} y partes.perfil=vacia; sin start_activities_date"}],
    esperado=ADV("sin perfil no hay antigüedad ni identidad tributaria: avisar y no asumir antigüedad"))

# 4 · Croma con las búsquedas del representante y socios no consultadas (media)
r = base.copiar_base("B06", "G02", "d", 4, "croma-no-consultada-parcial")
def cr_parcial(d):
    for b in d["crudo"]["busquedas"]:
        if b["rol"] != "razon_social":
            b["estado"] = "no_consultada"
            b["resultados"] = []
    for k in list(d["partes"]):
        if not k.startswith("razon_social:"):
            d["partes"][k] = "vacia"
base.mutar(r["carpeta"], "CR", cr_parcial)
base.escribir_meta(r, complejidad="media",
    descripcion="B06 con Croma conectada pero solo consultó la razón social; representante y socios figuran no_consultada con resultados vacíos.",
    defectos=[{"tipo": "parte_vacia", "fuente": "CR", "campo": "busquedas",
               "detalle": "busquedas de representante y socio con estado=no_consultada; partes correspondientes vacia"}],
    esperado=ADV("ausencia de resultados en representante y socios no es 'limpio': avisar que no se consultaron sanciones ni sentencias de las personas"))

# 5 · ALTA: FA conectada con todas las partes vacías + CR no consultada, pyme de construcción (alta)
r = base.copiar_base("B09", "G02", "d", 5, "fa-toda-vacia-croma-no-consultada")
c = r["carpeta"]
def fa_vacia(d):
    for k in list(d["partes"]):
        d["partes"][k] = "vacia"
    d["crudo"] = {"estado": "conectada"}
base.mutar(c, "FA", fa_vacia)
def cr_nada(d):
    for b in d["crudo"]["busquedas"]:
        b["estado"] = "no_consultada"
        b["resultados"] = []
    for k in list(d["partes"]):
        d["partes"][k] = "vacia"
base.mutar(c, "CR", cr_nada)
base.escribir_meta(r, complejidad="alta",
    descripcion="B09 construcción (cobra a 60 días, cuota vigente) con FA marcada conectada pero todas sus partes vacías (sin perfil, socios, resumen mensual, boletas, TGR) y Croma conectada con ninguna búsqueda consultada.",
    defectos=[{"tipo": "parte_vacia", "fuente": "FA", "campo": "partes",
               "detalle": "estado=conectada, todas las partes vacia, crudo sin datos"},
              {"tipo": "parte_vacia", "fuente": "CR", "campo": "busquedas",
               "detalle": "todas las busquedas no_consultada, partes vacia"}],
    esperado=ADV("dos fuentes 'conectadas' sin contenido: avisar que no hay ventas tributarias, socios, deuda TGR ni verificación de sanciones; no leer vacío como limpio"))
