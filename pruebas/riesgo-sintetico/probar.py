"""Corre modules/riesgo contra el dataset sintético y deja resultados.json + una tabla en pantalla.

    python3 pruebas/riesgo-sintetico/generar.py   # una vez
    python3 pruebas/riesgo-sintetico/probar.py

No cambia nada de modules/riesgo: usa su punto de entrada (`armar_expediente`, `evaluar_pyme`,
`aplicar_respuestas`) con `fixtures=` apuntando a esta carpeta.
"""
from __future__ import annotations

import json
import os
import sys
import time
import traceback
from datetime import date

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(AQUI, "..", "..", "modules")))
from riesgo import FUENTES, aplicar_respuestas, armar_expediente, evaluar_pyme  # noqa: E402

CORTE = date(2026, 12, 6)
PYMES = os.path.join(AQUI, "pymes")


def correr(c):
    exp = armar_expediente({"rut": c["rut"], "razon_social": c["razon_social"], "slug": c["slug"]},
                           consentimiento={"alcance": list(FUENTES), "aceptado_en": "2026-12-05"},
                           corte=CORTE, usar_mocks=True, fixtures=PYMES)
    t0 = time.time()
    ev = evaluar_pyme(exp)
    seg = time.time() - t0
    cal = ev["calificacion"]
    fila = {
        "slug": c["slug"], "grupo": c["grupo"], "esperado": c["esperado"], "por_que": c["por_que"],
        "estado": ev["estado"], "global": cal["global"], "pd": cal["pd"], "tramo": cal["tramo"], "semaforo": cal["semaforo"],
        "confianza": cal["confianza_global"], "motivos": cal["motivos"], "segundos": round(seg, 2),
        "compuertas_caidas": [k for k, v in ev["compuertas"].items() if isinstance(v, dict) and v.get("pasa") is False],
        "disparadores": [d["id"] for d in ev["disparadores"] if d["activo"]],
        "disparadores_texto": {d["id"]: d["valor"] for d in ev["disparadores"] if d["activo"]},
        "areas": {a["area"]: a["puntaje_ajustado"] for a in ev["areas"]},
        "informe": [i["texto"] for i in ev.get("informe") or []],
        "faltantes": [f["id"] for f in ev["faltantes"]],
        "dscr": next((v["valor"] for v in ev["variables"] if v["codigo"] == "cobertura_cuota"), None),
    }
    # entrevista: todo explicado (mejor caso) y todo contradicho (peor caso)
    for nombre, estado in (("si_explica_todo", "explicada"), ("si_contradice_todo", "contradicha")):
        resp = [{"id": f["id"], "estado": estado, "resumen": "respuesta sintética"} for f in ev["faltantes"]]
        try:
            s = aplicar_respuestas(ev, resp, expediente=exp)
            sc = s.get("calificacion") or {}
            fila[nombre] = {"estado": s["estado"], "semaforo": sc.get("semaforo"), "global": sc.get("global"),
                            "filtro": (s.get("filtro") or {}).get("pasa")}
        except Exception as e:  # noqa: BLE001
            fila[nombre] = {"error": f"{type(e).__name__}: {e}"}
    return fila


def cumple(f):
    e = f["esperado"]
    sem = e.get("semaforo", "")
    ok_sem = (sem == f["semaforo"] or (sem.startswith("no ") and f["semaforo"] != sem[3:])
              or (" o " in sem and f["semaforo"] in sem) or sem == "sin caerse")
    ok_disp = all(d in f["disparadores"] for d in e.get("disparadores", []))
    ok_comp = e.get("compuerta") in (None, *f["compuertas_caidas"])
    return ok_sem and ok_disp and ok_comp


def main():
    casos = json.load(open(os.path.join(AQUI, "casos.json")))
    filas = []
    for c in casos:
        try:
            f = correr(c)
            f["cumple"] = cumple(f)
        except Exception as e:  # noqa: BLE001
            f = {"slug": c["slug"], "grupo": c["grupo"], "esperado": c["esperado"], "por_que": c["por_que"],
                 "error": f"{type(e).__name__}: {e}", "traza": traceback.format_exc()[-1500:], "cumple": False}
        filas.append(f)
        if "error" in f:
            print(f"{f['slug']:34} ERROR {f['error']}")
        else:
            print(f"{f['slug']:34} {f['semaforo']:8} global={f['global']!s:5} pd={f['pd']!s:8} dscr={round(f['dscr'], 2) if f['dscr'] is not None else None!s:6} "
                  f"comp={','.join(f['compuertas_caidas']) or '-':6} disp={','.join(f['disparadores']) or '-':16} "
                  f"esp={f['esperado'].get('semaforo')!s:12} {'OK' if f['cumple'] else 'NO'} "
                  f"| explica→{f['si_explica_todo'].get('semaforo', f['si_explica_todo'].get('error'))} "
                  f"contradice→{f['si_contradice_todo'].get('estado', f['si_contradice_todo'].get('error'))}")
    with open(os.path.join(AQUI, "resultados.json"), "w") as fh:
        json.dump(filas, fh, ensure_ascii=False, indent=1)
    n_ok = sum(f["cumple"] for f in filas)
    print(f"\n{n_ok}/{len(filas)} casos como esperaría un analista")
    dist = {}
    for f in filas:
        dist[f.get("semaforo", "error")] = dist.get(f.get("semaforo", "error"), 0) + 1
    print("semáforos:", dist)


if __name__ == "__main__":
    main()
