import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G03", "c")

M13 = ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05",
       "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]


def defecto(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


# 1. Hueco de 2 meses seguidos en las 4 fuentes de flujo
r = base.nuevo_set("G03", "c", 1, "hueco-2-meses-todas", rubro="comercio", ventas=9_000_000, semilla=3301)
base.recortar_meses(r["carpeta"], ["2026-03", "2026-04"])
base.escribir_meta(
    r, complejidad="media",
    descripcion="Pyme con 13 meses de historia, pero mar y abr-2026 no existen en ERP, Payku, banco ni SII (hueco de 2 meses en todas).",
    defectos=[defecto("hueco_meses", "varias", "2026-03..2026-04", "2 meses consecutivos sin registros en PK, FA, ERP y BA")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "calificar con alerta de hueco en la historia; no tratar los meses faltantes como ventas cero"})

# 2. Hueco de 4 meses solo en ERP y Payku; banco y SII completos
r = base.nuevo_set("G03", "c", 2, "hueco-4-meses-erp-y-payku", rubro="restaurante", ventas=12_000_000, semilla=3302)
base.recortar_meses(r["carpeta"], ["2026-05", "2026-06", "2026-07", "2026-08"], fuentes=["ERP", "PK"])
base.escribir_meta(
    r, complejidad="media",
    descripcion="Restaurante con ERP y Payku sin datos de may a ago-2026 (4 meses); banco y SII sí tienen los 13 meses.",
    defectos=[defecto("hueco_meses", "ERP", "2026-05..2026-08", "4 meses sin documentos, pagos ni movimientos"),
              defecto("hueco_meses", "PK", "2026-05..2026-08", "4 meses sin transacciones ni conciliaciones"),
              defecto("ventana_desalineada", "varias", None, "BA y FA cubren 13 meses; ERP y PK tienen un corte de 4 meses en el medio")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "las fuentes se contradicen en cobertura; advertir que el cruce entre fuentes no es confiable en esos meses"})

# 3. Solo hay datos del mes 13 (nov-2026) en las 4 fuentes
r = base.nuevo_set("G03", "c", 3, "solo-el-ultimo-mes", rubro="almacen", ventas=4_000_000, semilla=3303)
base.recortar_meses(r["carpeta"], M13[:-1])
base.escribir_meta(
    r, complejidad="media",
    descripcion="Pyme declarada con actividades desde 2018, pero en todas las fuentes de flujo solo existe nov-2026; los 12 meses anteriores se borraron.",
    defectos=[defecto("historia_corta", "varias", "n_meses", "solo 1 mes de datos"),
              defecto("hueco_meses", "varias", "2025-11..2026-10", "12 meses sin registros pese a inicio_actividades=2018-05-01")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "un solo mes en una empresa antigua no es historia corta legítima sino datos truncados; no se debe calificar"})

# 4. Ventanas distintas por fuente (todas contiguas, sin huecos internos)
r = base.nuevo_set("G03", "c", 4, "ventanas-distintas-por-fuente", rubro="ferreteria", ventas=10_000_000, semilla=3304)
c = r["carpeta"]
base.recortar_meses(c, M13[:7], fuentes=["PK"])    # PK: solo jun-2026 a nov-2026 (6 meses)
base.recortar_meses(c, M13[:4], fuentes=["BA"])    # BA: 9 meses (mar a nov-2026)
base.recortar_meses(c, M13[:1], fuentes=["ERP"])   # ERP: 12 meses (dic-2025 a nov-2026)
base.escribir_meta(
    r, complejidad="media",
    descripcion="Ferretería con ventanas de distinta largo: SII 13 meses, ERP 12, banco 9 y Payku 6; todas terminan en nov-2026 y no tienen huecos internos.",
    defectos=[defecto("ventana_desalineada", "PK", None, "solo jun a nov-2026 (6 meses)"),
              defecto("ventana_desalineada", "BA", None, "solo mar a nov-2026 (9 meses)"),
              defecto("ventana_desalineada", "ERP", None, "dic-2025 a nov-2026 (12 meses)"),
              defecto("ventana_desalineada", "FA", None, "13 meses completos (referencia)")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "las ventanas no coinciden: advertir y no comparar fuentes sobre meses que una de ellas no cubre"})

# 5. Historia corta legítima (6 meses) + hueco de 3 meses en ERP y banco
r = base.nuevo_set("G03", "c", 5, "seis-meses-con-hueco-de-3", rubro="servicios_ti", ventas=7_000_000, n_meses=6,
                   inicio_actividades="2026-06-01", tendencia=0.0, semilla=3305)
base.recortar_meses(r["carpeta"], ["2026-08", "2026-09", "2026-10"], fuentes=["ERP", "BA"])
base.escribir_meta(
    r, complejidad="media",
    descripcion="Empresa de servicios TI iniciada en jun-2026 (6 meses de historia) y además ERP y banco sin datos de ago a oct-2026.",
    defectos=[defecto("historia_corta", "varias", "n_meses", "6 meses desde inicio_actividades=2026-06-01"),
              defecto("hueco_meses", "ERP", "2026-08..2026-10", "3 de 6 meses sin registros"),
              defecto("hueco_meses", "BA", "2026-08..2026-10", "3 de 6 meses sin movimientos")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "historia corta más un hueco que deja solo 3 meses visibles en ERP y banco: advertir con alerta fuerte de datos insuficientes"})
