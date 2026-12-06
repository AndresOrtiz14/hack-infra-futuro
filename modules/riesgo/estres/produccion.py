"""Pasa un expediente de 7 fuentes a la forma con que llega por el camino de producción
(senales/src/expediente.ts -> senales/riesgo/puente.py): sin BA, con los movimientos del banco dentro del ERP, FA
reducido a lo que pide senales y Croma solo con sanciones. Aproximación para medir cuánto cambia V6; no es el puente."""
from __future__ import annotations

import copy
from typing import Any, Dict

PARTES_FA = ("estado", "enrolada_ahora", "perfil", "certificado", "categoria", "actividades", "socios",
             "representantes", "carpeta_tributaria", "resumen_mensual", "docs_compra", "tgr_deuda", "tgr_convenios")


def a_produccion(exp: Dict[str, Any]) -> Dict[str, Any]:
    e = copy.deepcopy(exp)
    fu = e["fuentes"]
    ba = (fu.get("BA") or {}).get("crudo") or {}
    erp = fu.get("ERP")
    if erp and erp.get("estado") == "conectada" and ba.get("movimientos"):
        erp["crudo"]["movimientos"] = [
            {"cuenta": "banco", "fecha": str(m.get("post_date") or "")[:10], "monto": m.get("amount"),
             "concepto": (m.get("description") or "").lower(), "referencia": m.get("id")}
            for m in ba["movimientos"] if not m.get("pending")]
    fu["BA"] = {"estado": "vacia", "motivo": "fuera_del_consentimiento", "obtenido_en": None,
                "periodo": {"desde": None, "hasta": None}, "partes": {}, "mock": True, "crudo": {}}
    e["consentimiento"]["alcance"] = [x for x in e["consentimiento"].get("alcance") or [] if x != "BA"]
    fa = fu.get("FA")
    if fa and isinstance(fa.get("crudo"), dict):
        fa["crudo"] = {k: v for k, v in fa["crudo"].items() if k in PARTES_FA or k.startswith("boletas_")}
        fa["partes"] = {k: v for k, v in (fa.get("partes") or {}).items() if k in fa["crudo"]}
    cr = fu.get("CR")
    if cr and isinstance(cr.get("crudo"), dict):
        cr["crudo"]["busquedas"] = [b for b in cr["crudo"].get("busquedas") or [] if b.get("tipo") == "sancion_cmf"]
    return e
