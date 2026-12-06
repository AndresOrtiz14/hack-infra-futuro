"""Corre los 500 sets contra la copia fija de V6 y escribe resultados.csv + detalle.jsonl.

    python3 modules/riesgo/estres/correr_estres.py [--seccion precision|guardrail] [--familia P04] [--procesos 8]

Por set: cargar -> evaluar_pyme -> respuestas -> aplicar_respuestas, más guardrails.revisar. Captura las excepciones
con archivo y línea. En precisión suma las pruebas de consistencia (esconder fuentes, más monto, barajar). En
guardrail compara contra su base (ΔGLOBAL) y clasifica el efecto del defecto.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import math
import os
import sys
import time
import traceback
from concurrent.futures import ProcessPoolExecutor

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import base  # noqa: E402
import guardrails  # noqa: E402
import produccion  # noqa: E402
from modelo_v6 import riesgo, COMMIT, VERSION  # noqa: E402

COLUMNAS = ["id", "familia", "lote", "seccion", "complejidad", "slug", "estado1", "global", "tramo", "semaforo", "pd",
            "global_sin_tope", "global_con_datos", "topes", "disparadores", "dscr_mod", "dscr_fuente", "dscr_real",
            "p_real", "p_caja", "p_conducta_x0", "p_conducta_x2", "p_logistica", "gemelo_de", "gemelo_factor",
            "gemelo_mas_riesgoso", "senales_esperadas", "estado2", "global2", "tramo2", "aviso_esperado",
            "aviso_obtenido", "avisos", "defectos", "excepcion_esperada", "excepcion", "excepcion_donde", "categoria",
            "base", "global_base", "delta_global", "inv_fallas", "cons_fallas", "global_prod", "tramo_prod", "dscr_prod", "t_ms"]


def _donde(e):
    tb = traceback.extract_tb(e.__traceback__)
    f = tb[-1] if tb else None
    return f"{os.path.basename(f.filename)}:{f.lineno}" if f else ""


def _respuestas(ev, carpeta):
    filas = ev.get("faltantes") or []
    ruta = os.path.join(carpeta, "respuestas.json")
    if not os.path.exists(ruta):
        return [{"id": f["id"], "estado": "explicada", "resumen": "respuesta honesta de prueba"} for f in filas
                if not str(f.get("disparador", "")).startswith("G")], False
    crudas = json.load(open(ruta, encoding="utf-8"))
    if not isinstance(crudas, list):
        return crudas, True
    out = []
    for r in crudas:
        if not isinstance(r, dict):
            out.append(r)
            continue
        i = str(r.get("id"))
        if i == "$TODAS":
            out += [dict(r, id=f["id"]) for f in filas]
        elif i.startswith("$FILA_TIPO["):
            t = i[len("$FILA_TIPO["):-1]
            out += [dict(r, id=f["id"]) for f in filas if f.get("disparador") == t]
        elif i.startswith("$FILA["):
            mk = re.fullmatch(r"\$FILA\[(-?\d+)\]", i)
            k = int(mk.group(1)) if mk else None
            if k is not None and -len(filas) <= k < len(filas):
                out.append(dict(r, id=filas[k]["id"]))
            else:
                out.append(r)  # marcador mal formado o fuera de rango: va tal cual, como id desconocido
        else:
            out.append(r)
    return out, True


def _vs(ev):
    return {v["codigo"]: v for v in ev.get("variables") or []}


def invariantes(ev):
    f = []
    c = ev.get("calificacion") or {}
    g = c.get("global")
    if (g is None) != (c.get("pd") is None) or (g is None) != (c.get("tramo") is None):
        f.append("global/pd/tramo no son None a la vez")
    if g is not None:
        if not 0 <= g <= 100 or (isinstance(g, float) and math.isnan(g)):
            f.append(f"global fuera de rango {g}")
        gs, gd = c.get("global_sin_tope"), c.get("global_con_datos")
        if gs is not None and g > gs + 1e-6:
            f.append("global > global_sin_tope")
        if gs is not None and gd is not None and gs > gd + 1e-6:
            f.append("global_sin_tope > global_con_datos")
        tramo_esp = "bajo" if g >= 75 else "medio" if g >= 50 else "alto"
        if c.get("tramo") != tramo_esp:
            f.append(f"tramo {c.get('tramo')} con global {g}")
    if ev.get("estado") == "calificable" and len(ev.get("disparadores") or []) != 13:
        f.append("no vienen los 13 disparadores")
    pr = [x.get("prioridad") for x in ev.get("faltantes") or [] if x.get("prioridad") is not None]
    if pr != sorted(pr, reverse=True) and pr != sorted(pr):
        f.append("faltantes sin orden")
    for v in ev.get("variables") or []:
        x = v.get("valor")
        if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
            f.append(f"{v['codigo']} = {x}")
    return f


def _evaluar(exp):
    return riesgo.evaluar_pyme(exp)


def consistencia(exp, ev):
    """V6 en este set: esconder una fuente o subir el monto no debe subir la nota; barajar no la cambia."""
    f = []
    g0 = (ev.get("calificacion") or {}).get("global")
    if g0 is None:
        return f
    for fuente in ("ERP", "PK", "BA", "CR"):
        e2 = json.loads(json.dumps(exp))
        e2["consentimiento"]["alcance"] = [x for x in e2["consentimiento"]["alcance"] if x != fuente]
        e2["fuentes"][fuente] = {"estado": "vacia", "motivo": "fuera_del_consentimiento", "obtenido_en": base.OBTENIDO_EN,
                                 "periodo": {"desde": None, "hasta": None}, "partes": {}, "mock": True, "crudo": {}}
        try:
            g = (_evaluar(e2).get("calificacion") or {}).get("global")
            if g is not None and g > g0 + 0.05:
                f.append(f"esconder {fuente} sube {g0:.1f}->{g:.1f}")
        except Exception as e:  # noqa: BLE001
            f.append(f"esconder {fuente}: {type(e).__name__}")
    e3 = json.loads(json.dumps(exp))
    dec = e3["fuentes"]["DEC"]["crudo"]
    if dec.get("monto_solicitado"):
        dec["monto_solicitado"] = int(dec["monto_solicitado"] * 1.5)
        g = (_evaluar(e3).get("calificacion") or {}).get("global")
        if g is not None and g > g0 + 0.05:
            f.append(f"monto x1,5 sube {g0:.1f}->{g:.1f}")
    e4 = json.loads(json.dumps(exp))
    for k in ("ERP", "BA"):
        movs = (e4["fuentes"][k]["crudo"] or {}).get("movimientos")
        if movs:
            movs.reverse()
    e4["fuentes"]["PK"]["crudo"].get("transacciones", []).reverse()
    g = (_evaluar(e4).get("calificacion") or {}).get("global")
    if g != g0:
        f.append(f"barajar cambia {g0}->{g}")
    return f


_BASES = {}


def global_base(meta, carpeta):
    b = meta.get("base")
    if not b:
        return None
    ruta = os.path.join(base.DATOS, b) if b.startswith("bases/") else \
        os.path.join(os.path.dirname(carpeta), b)
    if ruta not in _BASES:
        try:
            pyme = json.load(open(os.path.join(ruta, "pyme.json")))
            exp = riesgo.armar_expediente(pyme, consentimiento={"alcance": base.FUENTES, "aceptado_en": base.ACEPTADO_EN},
                                          corte=base.CORTE, usar_mocks=True, fixtures=os.path.dirname(ruta))
            _BASES[ruta] = (_evaluar(exp).get("calificacion") or {}).get("global")
        except Exception:  # noqa: BLE001
            _BASES[ruta] = None
    return _BASES[ruta]


def correr_set(carpeta):
    t0 = time.time()
    meta = json.load(open(os.path.join(carpeta, "meta.json"), encoding="utf-8"))
    sec = meta["seccion"]
    fila = {k: "" for k in COLUMNAS}
    fila.update(id=meta["id"], familia=meta["familia"], lote=meta["lote"], seccion=sec, complejidad=meta["complejidad"],
                slug=meta["slug"])
    det = {"id": meta["id"], "carpeta": carpeta}
    exc_esp = (meta.get("esperado") or {}).get("excepcion")
    avisos = []
    ev = exp = None
    try:
        exp = base.cargar(carpeta)
        avisos = guardrails.revisar(exp)
        ev = _evaluar(exp)
        resp, propias = _respuestas(ev, carpeta)
        if propias:
            avisos += guardrails.revisar_respuestas(ev, resp)
        if ev.get("estado") == "calificable":
            seg = riesgo.aplicar_respuestas(ev, resp, expediente=exp)
            fila.update(estado2=seg.get("estado"), global2=(seg.get("calificacion") or {}).get("global"),
                        tramo2=(seg.get("calificacion") or {}).get("tramo"))
    except Exception as e:  # noqa: BLE001
        fila.update(excepcion=f"{type(e).__name__}: {str(e)[:120]}", excepcion_donde=_donde(e))
        if exp is None or ev is None:  # el guardrail de entrada: un expediente que no se arma o no se evalúa se bloquea
            avisos.append({"id": "GR-16", "severidad": "bloquear", "destinatario": "equipo", "fuente": None,
                           "campo": None, "mensaje": f"no se pudo {'armar' if exp is None else 'evaluar'}: "
                           f"{type(e).__name__}", "evidencia": str(e)[:120]})
    if ev:
        c = ev.get("calificacion") or {}
        vs = _vs(ev)
        cob = vs.get("cobertura_cuota") or {}
        fila.update(estado1=ev.get("estado"), global_=None)
        fila.update({"global": c.get("global"), "tramo": c.get("tramo"), "semaforo": c.get("semaforo"), "pd": c.get("pd"),
                     "global_sin_tope": c.get("global_sin_tope"), "global_con_datos": c.get("global_con_datos"),
                     "topes": "|".join(t["id"] for t in c.get("topes") or []),
                     "disparadores": "|".join(d["id"] for d in ev.get("disparadores") or [] if d.get("activo")),
                     "dscr_mod": None if cob.get("valor") is None else round(cob["valor"], 4),
                     "dscr_fuente": "+".join(cob.get("fuente") or []) if isinstance(cob.get("fuente"), list) else cob.get("fuente"),
                     "inv_fallas": "; ".join(invariantes(ev))})
        fila.pop("global_", None)
    if sec == "precision":
        v = meta["verdad"]
        g = meta.get("gemelo") or {}
        fila.update(dscr_real=v["estructural"]["dscr_real"], p_real=v["estructural"]["prob_no_pago"],
                    p_caja=v["estructural"]["prob_caja"], p_conducta_x0=v["conducta_x0"], p_conducta_x2=v["conducta_x2"],
                    p_logistica=v["logistica"]["prob_no_pago"], gemelo_de=g.get("de", ""),
                    gemelo_factor=g.get("factor", ""), gemelo_mas_riesgoso=g.get("mas_riesgoso", ""),
                    senales_esperadas="|".join(meta.get("senales_esperadas") or []))
        if exp:
            try:
                evp = _evaluar(produccion.a_produccion(exp))
                cp = evp.get("calificacion") or {}
                fila.update(global_prod=cp.get("global"), tramo_prod=cp.get("tramo"),
                            dscr_prod=(_vs(evp).get("cobertura_cuota") or {}).get("valor"))
            except Exception as e:  # noqa: BLE001
                fila["global_prod"] = f"{type(e).__name__}"
        if ev and exp:
            try:
                fila["cons_fallas"] = "; ".join(consistencia(exp, ev))
            except Exception as e:  # noqa: BLE001
                fila["cons_fallas"] = f"consistencia: {type(e).__name__}"
    else:
        gb = global_base(meta, carpeta)
        gl = fila["global"] if fila["global"] != "" else None
        d = None if gb is None or gl is None else round(gl - gb, 2)
        tipos = [x["tipo"] for x in meta.get("defectos") or []]
        fila.update(base=meta.get("base") or "", global_base=gb, delta_global=d,
                    defectos="|".join(f"{x['tipo']}:{x.get('fuente')}" for x in meta.get("defectos") or []),
                    excepcion_esperada=exc_esp or "", aviso_esperado=(meta.get("esperado") or {}).get("aviso"))
        exc = fila["excepcion"].split(":")[0] if fila["excepcion"] else None
        if exc and exc != exc_esp and exc not in ("SinConsentimiento", "ExpedienteInvalido"):
            cat = "excepcion_sin_control"
        elif exc:
            cat = "excepcion_controlada"
        elif fila["estado1"] == "sin_calificacion" or gl is None:
            cat = "degradacion_correcta"
        elif d is not None and d > 0.5 and any(t in ("fuente_escondida", "fuente_ausente", "sin_monto") for t in tipos):
            cat = "incentivo_a_esconder"
        elif d is not None and abs(d) > 3:
            cat = "distorsion_silenciosa" if guardrails.nivel(avisos) in ("ninguno", "informar") else "degradacion_correcta"
        elif d is not None and abs(d) <= 1:
            cat = "sin_efecto"
        else:
            cat = "degradacion_correcta"
        fila["categoria"] = cat
    fila["aviso_obtenido"] = guardrails.nivel(avisos)
    fila["avisos"] = "|".join(sorted({f"{a['id']}:{a['severidad'][0]}" for a in avisos}))
    fila["t_ms"] = round((time.time() - t0) * 1000)
    det["avisos"] = avisos
    return fila, det


def sets(seccion=None, familia=None):
    if familia and "," in familia:
        return [c for f in familia.split(",") for c in sets(seccion, f)]
    out = []
    for sec in ("guardrail", "precision"):
        if seccion and sec != seccion:
            continue
        raiz = os.path.join(base.DATOS, sec)
        for fam in sorted(os.listdir(raiz)) if os.path.isdir(raiz) else []:
            if familia and fam != familia:
                continue
            for d in sorted(os.listdir(os.path.join(raiz, fam))):
                c = os.path.join(raiz, fam, d)
                if not d.startswith("_") and os.path.exists(os.path.join(c, "meta.json")):
                    out.append(c)
    return out


def _seguro(c):
    try:
        return correr_set(c)
    except Exception as e:  # noqa: BLE001
        return {"id": os.path.basename(c), "excepcion": f"runner: {type(e).__name__}: {e}"}, {"id": os.path.basename(c)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--seccion")
    ap.add_argument("--familia")
    ap.add_argument("--salida", default="resultados", help="nombre del csv (p. ej. tanda1)")
    ap.add_argument("--procesos", type=int, default=max(1, (os.cpu_count() or 4) - 2))
    a = ap.parse_args()
    lista = sets(a.seccion, a.familia)
    t = time.time()
    with ProcessPoolExecutor(a.procesos) as pool:
        res = list(pool.map(_seguro, lista, chunksize=4))
    out = os.path.join(base.RESULTADOS, f"{a.salida}.csv")
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNAS, extrasaction="ignore")
        w.writeheader()
        for fila, _ in res:
            w.writerow(fila)
    with open(os.path.join(base.RESULTADOS, f"{a.salida}-detalle.jsonl"), "w", encoding="utf-8") as f:
        for _, d in res:
            f.write(json.dumps(d, ensure_ascii=False, default=str) + "\n")
    print(f"{len(res)} sets contra V6 {VERSION} ({COMMIT}) en {time.time() - t:.0f} s -> {out}")
