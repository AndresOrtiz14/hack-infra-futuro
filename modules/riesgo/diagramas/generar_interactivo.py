"""Genera modelo-interactivo.html: el diagrama fundacional del modelo de riesgo, clicable, con el detalle
de cada modelo interno y los valores reales de la Panadería Los Aromos (mocks).

    python3 modules/riesgo/diagramas/generar_interactivo.py

El HTML no depende de internet: todo (datos, estilos y código) va dentro del archivo.
"""
from __future__ import annotations

import json
import os
import sys
from datetime import date

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(AQUI, "..", "..")))

import riesgo  # noqa: E402
from riesgo import normalizar, scorecard  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
exp = riesgo.armar_expediente(PYME, consentimiento={"alcance": list(riesgo.FUENTES), "aceptado_en": "2026-12-05T20:00:00Z"},
                              corte=date(2026, 12, 6), usar_mocks=True)
ev = riesgo.evaluar_pyme(exp)
n = normalizar.normalizar(exp)
# ---------- escenarios de la entrevista (respuestas grabadas en los fixtures) ----------
FIX = os.path.join(AQUI, "..", "..", "..", "demo", "fixtures", "pymes", PYME["slug"])
escenarios = {}
for clave, archivo in (("buenas", "respuestas-buenas.json"), ("malas", "respuestas-malas.json")):
    with open(os.path.join(FIX, archivo)) as f:
        respuestas = json.load(f)
    respuestas = respuestas.get("respuestas", respuestas) if isinstance(respuestas, dict) else respuestas
    resultado = riesgo.aplicar_respuestas(ev, respuestas, expediente=exp)
    escenarios[clave] = dict(resultado, respuestas=respuestas)

pk = {m: round(v / 1.19) for m, v in n["pk"]["cobrado_mes"].items()}
series = {"SII declarado (neto)": n["fa"]["ventas_mes"], "Payku cobrado / 1,19": pk, "ERP (neto)": n["erp"]["ventas_mes"]}
if (n.get("ba") or {}).get("entradas_mes"):  # 0.5.0: el banco por Fintoc, si la pyme lo conectó
    series["Banco: entradas / 1,19"] = {m: round(v / 1.19) for m, v in n["ba"]["entradas_mes"].items()}
DATA = {
    "pyme": "Panadería Los Aromos SpA (ficticia)",
    "corte": ev["corte"],
    "version_modelo": ev["version_modelo"],
    "version_scorecards": ev["version_scorecards"],
    "estado": ev["estado"],
    "fuentes": {k: {"estado": f["estado"], "motivo": f.get("motivo"), "partes": f.get("partes") or {}} for k, f in exp["fuentes"].items()},
    "conteos": {
        "PK": {"transacciones": len(exp["fuentes"]["PK"]["crudo"]["transacciones"]),
               "conciliaciones": len(exp["fuentes"]["PK"]["crudo"]["conciliaciones"])},
        "FA": {"partes": len(exp["fuentes"]["FA"]["partes"])},
        "CR": {"busquedas": len(exp["fuentes"]["CR"]["crudo"]["busquedas"]),
               "coincidencias": n["cr"]["coincidencias"]},
        "ERP": {k: len(exp["fuentes"]["ERP"]["crudo"][k]) for k in ("documentos", "pagos", "cuentas", "movimientos")},
        "BA": {"movimientos": len((exp["fuentes"]["BA"].get("crudo") or {}).get("movimientos") or [])},
    },
    "meses": n["meses"],
    "series": series,
    "compuertas": ev["compuertas"],
    "variables": ev["variables"],
    "areas": ev["areas"],
    "scorecards": SCORECARDS,
    "disparadores": ev["disparadores"],
    "calificacion": ev["calificacion"],
    "informe": ev.get("informe", []),
    "requiere_entrevista": ev["requiere_entrevista"],
    "faltantes": ev["faltantes"],
    "escenarios": escenarios,
    "indicadores_estandar": ev.get("indicadores_estandar", []),
    "cinco_c": ev.get("cinco_c", []),
    "estres": ev.get("estres", {}),
}

with open(os.path.join(AQUI, "plantilla-interactivo.html")) as f:
    html = f.read()
with open(os.path.join(AQUI, "modelo-general.svg")) as f:
    svg = f.read()  # exportado desde el bloque Mermaid de MODELO.md
html = html.replace("<!--__SVG__-->", svg)
html = html.replace("/*__DATA__*/null", json.dumps(DATA, ensure_ascii=False, default=str).replace("</", "<\\/"))
salida = os.path.join(AQUI, "modelo-interactivo.html")
with open(salida, "w") as f:
    f.write(html)
print("escrito", salida, f"({len(html) // 1024} KB)")
