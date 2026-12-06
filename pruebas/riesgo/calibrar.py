"""Loop de calibración del modelo de riesgo con decenas de miles de pymes sintéticas (solo biblioteca estándar).

    python3 pruebas/riesgo/generar_fichas.py --semilla 1001 --n 60000 --salida pruebas/riesgo/calibracion/entrenar.pkl
    python3 pruebas/riesgo/generar_fichas.py --semilla 2002 --n 20000 --salida pruebas/riesgo/calibracion/validar.pkl
    python3 pruebas/riesgo/generar_fichas.py --semilla 3003 --n 20000 --salida pruebas/riesgo/calibracion/test.pkl
    python3 pruebas/riesgo/calibrar.py

Tres poblaciones distintas para no hacerse trampa: con *entrenar* se prueban los cambios, con *validar* se decide qué
queda (si mejora en entrenar y no en validar, se está aprendiendo el ruido) y *test* se mira una sola vez al final.
La verdad es nuestra (`generar_poblacion.prob_no_pago`); para no copiarla, cada resultado se repite con 30 verdades
perturbadas (cada coeficiente ×0,5 a ×1,5).

Etapas:
1. **Ordenar**, por descenso por coordenadas con pasos que se achican, sobre el AUC esperado de entrenar (la chance de
   que una pyme que no paga quede con peor global que una que paga, con la probabilidad real de cada una como peso):
   - ronda A: pesos de áreas y variables, castigos y piso. Cada peso entre la mitad y el doble del de Marco (nunca 0:
     lo que la verdad sintética no mira puede importar en la real);
   - ronda B: lo de A más los cortes de los tramos de cada variable (todos × un factor entre 0,6 y 1,6).
   Queda la ronda que gana en validar **y** en la mayoría de las verdades perturbadas.
2. **Calibrar la PD**: pendiente y ancla de la logística ajustadas a la probabilidad real (regresión logística con
   etiquetas blandas, en entrenar). No cambia el orden.
3. **Tramos**: los cortes del global donde la PD cruza las referencias de la CMF (cap. B-1, genéricas sin garantía):
   bajo = PD menor que la de un deudor al día (4,91 %); alto = PD mayor que la de uno con 1 a 29 días de mora (22,93 %).

El global de cada pyme sale de `fichas.global_rapido`, que da exactamente lo mismo que riesgo.evaluar_pyme
(`python3 pruebas/riesgo/fichas.py` lo comprueba). Escribe pruebas/riesgo/calibracion/{propuesta.json,
scorecards-calibrado.json, reporte.md}. No toca scorecards.json.
"""
from __future__ import annotations

import copy
import json
import math
import os
import pickle
import random
import sys
import time
from multiprocessing import Pipe, Process

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)

import fichas  # noqa: E402
import generar_poblacion as gp  # noqa: E402
from riesgo import scorecard  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402

DIR = os.environ.get("CALIBRAR_DIR") or os.path.join(AQUI, "calibracion")
PROCESOS = int(os.environ.get("CALIBRAR_PROCESOS", "6"))
MEJORA_MIN = 0.0003     # con 55 mil pymes el AUC tiene error ±0,002; un cambio debe sumar al menos esto
MAX_PASADAS = int(os.environ.get("CALIBRAR_PASADAS", "8"))
PACIENCIA = 2           # pasadas seguidas sin mejorar en validar antes de parar
PASOS = [(0.6, 0.8, 1.25, 1.6), (0.8, 0.9, 1.1, 1.25), (0.9, 0.95, 1.05, 1.1)]
N_VERDADES = 30
# Cortes que no se mueven: vienen de una norma o una referencia de mercado (su "fuente" en scorecards.json), o tienen
# un sentido fijo (coherencia: menos de la mitad, alguna, todas). Que un banco los reconozca vale más que el AUC.
TRAMOS_FIJOS = {"cobertura_cuota", "cobertura_cuota_estresada", "deuda_financiera_ebitda", "dpo", "antiguedad_meses",
                "hhi_clientes", "coherencia_con_sii"}
ACOTADAS = {"fraccion", "si_no"}  # además orden_contable: no pasan de 1, así que ningún corte puede pasar de 1


def unidades():
    """codigo → unidad, de una evaluación del demo (las unidades no dependen de la pyme)."""
    from datetime import date
    import riesgo
    exp = riesgo.armar_expediente({"rut": "77123456-7", "razon_social": "DEMO", "slug": "panaderia-los-aromos"},
                                  consentimiento={"alcance": list(riesgo.FUENTES), "aceptado_en": "x"},
                                  corte=date(2026, 12, 6), usar_mocks=True)
    return {v["codigo"]: v["unidad"] for v in riesgo.evaluar_pyme(exp)["variables"]}


UNIDADES = None


# ---------- fichas con los tramos de una configuración ----------

def _firma(tramos):
    return json.dumps(tramos, sort_keys=True)


def poner_tramos(fs, cfg, cache):
    """Recalcula los puntos de las variables cuyos tramos cambiaron respecto de `cache` (dict (área, var) → firma)."""
    for ai, ca in enumerate(cfg["areas"].values()):
        for vi, cv in enumerate(ca["variables"].values()):
            firma = _firma(cv["tramos"])
            if cache.get((ai, vi)) == firma:
                continue
            for f in fs:
                pts, valor, q, castiga = f["vars"][ai][vi]
                if q is not None:
                    f["vars"][ai][vi] = (scorecard.tramo(valor, cv["tramos"])[1], valor, q, castiga)
            cache[(ai, vi)] = firma


_CACHES = {}  # id de la lista de fichas → tramos con que están calculados sus puntos (salen con los de Marco)


def globales(fs, cfg):
    poner_tramos(fs, cfg, _CACHES.setdefault(id(fs), _cache_inicial(SCORECARDS)))
    C = fichas.compilar(cfg)
    return [fichas.global_rapido(f, C) for f in fs]


def cargar(nombre):
    with open(os.path.join(DIR, nombre + ".pkl"), "rb") as fh:
        return [f for f in pickle.load(fh)["fichas"] if f["pasa"]]


def _cache_inicial(cfg):
    return {(ai, vi): _firma(cv["tramos"]) for ai, ca in enumerate(cfg["areas"].values())
            for vi, cv in enumerate(ca["variables"].values())}


# ---------- procesos: cada uno con su parte de entrenar ----------

def _trabajador(conn, ruta):
    with open(ruta, "rb") as fh:
        fs = pickle.load(fh)
    conn.send(len(fs))
    while True:
        cfg = conn.recv()
        if cfg is None:
            break
        gs = globales(fs, cfg)
        conn.send([(g, f["v"]["p"]) for g, f in zip(gs, fs) if g is not None])


class Entrenar:
    def __init__(self, k=PROCESOS):
        # se reparte entrenar en un archivo por proceso: así ninguno carga las 60 mil
        todas = cargar("entrenar")
        rutas = []
        os.makedirs(os.path.join(DIR, "partes"), exist_ok=True)
        for i in range(k):
            rutas.append(os.path.join(DIR, "partes", f"entrenar-{i}.pkl"))
            with open(rutas[-1], "wb") as fh:
                pickle.dump(todas[i::k], fh, protocol=pickle.HIGHEST_PROTOCOL)
        del todas
        self.conns, self.procs = [], []
        for i in range(k):
            a, b = Pipe()
            p = Process(target=_trabajador, args=(b, rutas[i]), daemon=True)
            p.start()
            self.conns.append(a)
            self.procs.append(p)
        self.n = sum(c.recv() for c in self.conns)

    def auc(self, cfg):
        for c in self.conns:
            c.send(cfg)
        pares = []
        for c in self.conns:
            pares.extend(c.recv())
        return auc_esperado(pares)

    def cerrar(self):
        for c in self.conns:
            c.send(None)
        for p in self.procs:
            p.join(5)


# ---------- métricas ----------

def auc_esperado(pares):
    """pares = [(global, p)]. P(global de una que no paga < global de una que paga), con p como peso. Empates: ½.
    Con p = 0/1 es el AUC de siempre."""
    pares = sorted(pares)
    num = 0.0
    total_paga = paga_arriba = sum(1 - p for _, p in pares)
    den = sum(p * (total_paga - (1 - p)) for _, p in pares)
    i = 0
    while i < len(pares):
        j = i
        while j < len(pares) and pares[j][0] == pares[i][0]:
            j += 1
        grupo = pares[i:j]
        paga_g = sum(1 - p for _, p in grupo)
        paga_arriba -= paga_g
        for _, p in grupo:
            num += p * (paga_arriba + 0.5 * (paga_g - (1 - p)))
        i = j
    return num / den if den else float("nan")


def rangos(xs):
    orden = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(orden):
        j = i
        while j + 1 < len(orden) and xs[orden[j + 1]] == xs[orden[i]]:
            j += 1
        for k in range(i, j + 1):
            r[orden[k]] = (i + j) / 2
        i = j + 1
    return r


def spearman(a, b):
    ra, rb = rangos(a), rangos(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    va = math.sqrt(sum((x - ma) ** 2 for x in ra))
    vb = math.sqrt(sum((y - mb) ** 2 for y in rb))
    return cov / (va * vb) if va and vb else float("nan")


def error_calibracion(pds, ps, grupos=20):
    """Promedio ponderado de |PD media − p media| por grupo de PD (20 grupos), en probabilidad."""
    orden = sorted(range(len(pds)), key=lambda i: pds[i])
    tam = len(orden) / grupos
    err = 0.0
    for g in range(grupos):
        idx = orden[int(g * tam):int((g + 1) * tam)]
        if idx:
            err += len(idx) * abs(sum(pds[i] for i in idx) / len(idx) - sum(ps[i] for i in idx) / len(idx))
    return err / len(orden)


def pd_de(g, cal):
    c = (cal["tramos"]["bajo"] + cal["tramos"]["medio"]) / 2
    z = math.log(1 / cal["pd_ancla"] - 1) + cal["pendiente"] * (g - c)
    return 1 / (1 + math.exp(z))


def tramo_de(g, cal):
    t = cal["tramos"]
    return "bajo" if g >= t["bajo"] else ("medio" if g >= t["medio"] else "alto")


def p_con(f, coefs):
    z = coefs["base"] + sum(coefs[k] * x for k, x in f["v"]["fac"].items())
    return 1 / (1 + math.exp(-z))


def metricas(fs, gs, cal, coefs=None):
    filas = [(g, f) for g, f in zip(gs, fs) if g is not None]
    ps = [f["v"]["p"] if coefs is None else p_con(f, coefs) for _, f in filas]
    gl = [g for g, _ in filas]
    pds = [pd_de(g, cal) for g in gl]
    trs = [tramo_de(g, cal) for g in gl]
    por_tramo = {}
    for tr, p, (_, f) in zip(trs, ps, filas):
        d = por_tramo.setdefault(tr, [0, 0.0, 0])
        d[0] += 1
        d[1] += p
        d[2] += f["v"]["no_pago"]
    dscr1 = [tr for tr, (_, f) in zip(trs, filas) if f["v"]["dscr"] < 1]
    return {
        "n": len(filas),
        "auc_esperado": auc_esperado(list(zip(gl, ps))),
        "auc_techo": auc_esperado([(-p, p) for p in ps]),
        "auc_realizado": auc_esperado([(g, float(f["v"]["no_pago"])) for g, f in filas]),
        "spearman_pd": spearman(pds, ps),
        "error_calibracion": error_calibracion(pds, ps),
        "pd_media": sum(pds) / len(pds),
        "p_media": sum(ps) / len(ps),
        "por_tramo": {tr: {"pymes": n, "p_media": s / n, "no_pagaron": k / n}
                      for tr, (n, s, k) in sorted(por_tramo.items(), key=lambda x: "bam".index(x[0][0]))},
        "dscr_bajo_1": len(dscr1),
        "dscr_bajo_1_en_tramo_bajo": sum(1 for tr in dscr1 if tr == "bajo"),
    }


def verdades_perturbadas(n=N_VERDADES, semilla=20261206):
    rnd = random.Random(semilla)
    return [{k: (v if k == "base" else v * rnd.uniform(0.5, 1.5)) for k, v in gp.COEFS.items()} for _ in range(n)]


# ---------- parámetros ----------

def parametros(base, con_tramos):
    """[(ruta, mínimo, máximo)] respecto de `base` (siempre el de Marco); ("tramos", área, variable) es un factor
    sobre todos los cortes de Marco."""
    global UNIDADES
    ps = []
    for a, d in base["areas"].items():
        w = d["peso_global"]
        ps.append((("areas", a, "peso_global"), w / 2, w * 2))
        for v, dv in d["variables"].items():
            w = dv["peso"]
            ps.append((("areas", a, "variables", v, "peso"), w / 2, w * 2))
            if not con_tramos or v in TRAMOS_FIJOS or not any("hasta" in t and t["hasta"] != 0 for t in dv["tramos"]):
                continue
            UNIDADES = UNIDADES or unidades()
            hi = 1.6
            tope = max((t["hasta"] for t in dv["tramos"] if "hasta" in t), default=0)
            if (UNIDADES.get(v) in ACOTADAS or v == "orden_contable") and tope > 0:
                hi = min(hi, 1 / tope)
            if hi > 1.0001:
                ps.append((("tramos", a, v), 0.6, hi))
    for s in ("alta", "media", "baja"):
        w = base["castigos"][s]
        ps.append((("castigos", s), w / 2, w * 2))
    ps.append((("calificacion", "faltas", "piso"), 20, 60))
    return ps


def leer(cfg, ruta, factores):
    if ruta[0] == "tramos":
        return factores.get(ruta[1:], 1.0)
    x = cfg
    for k in ruta:
        x = x[k]
    return x


def poner(cfg, ruta, valor, factores, base):
    if ruta[0] == "tramos":
        factores[ruta[1:]] = valor
        a, v = ruta[1:]
        cfg["areas"][a]["variables"][v]["tramos"] = [
            dict(t, hasta=round(t["hasta"] * valor, 4)) if "hasta" in t else dict(t)
            for t in base["areas"][a]["variables"][v]["tramos"]]
        return
    x = cfg
    for k in ruta[:-1]:
        x = x[k]
    x[ruta[-1]] = valor


def candidatos(ruta, actual, lo, hi, pasos):
    if ruta[-1] == "piso":
        xs = [actual + d for d in (-10, -5, 5, 10)] if pasos is PASOS[0] else [actual + d for d in (-4, -2, 2, 4)]
    else:
        xs = [actual * s for s in pasos]
    return sorted({round(min(hi, max(lo, x)), 3) for x in xs} - {round(actual, 3)})


# ---------- etapas ----------

def ordenar(inicio, base, ent, val, con_tramos, log, etiqueta):
    """Parte de `inicio`; los topes y los cortes de los tramos son siempre respecto de `base` (el de Marco)."""
    cfg, factores = copy.deepcopy(inicio), {}
    params = parametros(base, con_tramos)
    auc_e = ent.auc(cfg)
    auc_v = auc_esperado([(g, f["v"]["p"]) for g, f in zip(globales(val, cfg), val) if g is not None])
    mejor, sin_mejora = (auc_v, copy.deepcopy(cfg), dict(factores), 0), 0
    log.append(f"[{etiqueta}] {len(params)} parámetros · inicio: AUC entrenar {auc_e:.4f} · validar {auc_v:.4f}")
    print(log[-1], flush=True)
    for pasada in range(1, MAX_PASADAS + 1):
        pasos = PASOS[min(pasada - 1, len(PASOS) - 1)]
        t0, cambios = time.time(), 0
        orden = list(params)
        random.Random(pasada).shuffle(orden)  # sin orden fijo: que no gane siempre la primera variable
        for ruta, lo, hi in orden:
            actual = leer(cfg, ruta, factores)
            mejor_c = None
            for x in candidatos(ruta, actual, lo, hi, pasos):
                c, fc = copy.deepcopy(cfg), dict(factores)
                poner(c, ruta, x, fc, base)
                a = ent.auc(c)
                if a > auc_e + MEJORA_MIN and (mejor_c is None or a > mejor_c[0]):
                    mejor_c = (a, x, c, fc)
            if mejor_c:
                nombre = "/".join(ruta[1:] if ruta[0] == "areas" else ruta)
                log.append(f"  pasada {pasada}: {nombre} {actual:g} → {mejor_c[1]:g} "
                           f"(AUC entrenar {auc_e:.4f} → {mejor_c[0]:.4f})")
                auc_e, cfg, factores = mejor_c[0], mejor_c[2], mejor_c[3]
                cambios += 1
        auc_v = auc_esperado([(g, f["v"]["p"]) for g, f in zip(globales(val, cfg), val) if g is not None])
        log.append(f"[{etiqueta}] pasada {pasada} (pasos {pasos}, {time.time() - t0:.0f} s, {cambios} cambios): "
                   f"AUC entrenar {auc_e:.4f} · validar {auc_v:.4f}")
        print(log[-1], flush=True)
        if auc_v > mejor[0] + 1e-6:
            mejor, sin_mejora = (auc_v, copy.deepcopy(cfg), dict(factores), pasada), 0
        else:
            sin_mejora += 1
            if sin_mejora >= PACIENCIA:
                log.append(f"[{etiqueta}] {PACIENCIA} pasadas sin mejorar en validar: para")
                break
        if not cambios and pasos is PASOS[-1]:
            break
    log.append(f"[{etiqueta}] elegida la pasada {mejor[3]} (AUC validar {mejor[0]:.4f})")
    print(log[-1], flush=True)
    return mejor[1], mejor[2]


def ajustar_pd(gs_ps):
    """logit(PD) = α + β·global con etiquetas blandas p (Newton). Devuelve (α, β)."""
    xs = [(g - 70) / 10 for g, _ in gs_ps]
    ys = [p for _, p in gs_ps]
    a, b = -1.5, -0.5
    for _ in range(100):
        ga = gb = haa = hab = hbb = 0.0
        for x, y in zip(xs, ys):
            s = 1 / (1 + math.exp(-(a + b * x)))
            ga += s - y
            gb += (s - y) * x
            w = s * (1 - s)
            haa += w
            hab += w * x
            hbb += w * x * x
        det = haa * hbb - hab * hab
        da, db = (hbb * ga - hab * gb) / det, (haa * gb - hab * ga) / det
        a, b = a - da, b - db
        if abs(da) + abs(db) < 1e-12:
            break
    return a - b * 7, b / 10


def calificacion_cmf(cfg, alfa, beta):
    pi = {r["mora"]: r["sin_garantia"] for r in cfg["cmf_b1"]["genericas"]["pi"]}
    logit = lambda q: math.log(q / (1 - q))  # noqa: E731
    bajo = round((logit(pi["0"]) - alfa) / beta, 1)
    medio = round((logit(pi["1-29"]) - alfa) / beta, 1)
    centro = (bajo + medio) / 2
    return {"tramos": {"bajo": bajo, "medio": medio}, "pendiente": round(-beta, 4),
            "pd_ancla": round(1 / (1 + math.exp(-(alfa + beta * centro))), 4)}


# ---------- reporte ----------

def cambios(base, nueva, factores):
    out = []
    for ruta, _, _ in parametros(base, True):
        if ruta[0] == "tramos":
            if abs(factores.get(ruta[1:], 1.0) - 1) > 1e-9:
                a, v = ruta[1:]
                out.append((f"{a}/{v}/tramos", [t.get("hasta") for t in base["areas"][a]["variables"][v]["tramos"]],
                            [t.get("hasta") for t in nueva["areas"][a]["variables"][v]["tramos"]]))
            continue
        w0, w1 = leer(base, ruta, {}), leer(nueva, ruta, {})
        if abs(w1 - w0) > 1e-9:
            out.append(("/".join(ruta[1:] if ruta[0] == "areas" else ruta), w0, w1))
    for k in ("tramos", "pendiente", "pd_ancla"):
        a, b = base["calificacion"][k], nueva["calificacion"][k]
        if a != b:
            out.append((f"calificacion/{k}", a, b))
    return out


def fila(nombre, m):
    tr = " · ".join(f"{k} {100 * v['pymes'] / m['n']:.0f} % de las pymes, prob. real {100 * v['p_media']:.0f} %"
                    for k, v in m["por_tramo"].items())
    return (f"| {nombre} | {m['auc_esperado']:.3f} | {m['auc_realizado']:.3f} | {m['spearman_pd']:.3f} | "
            f"{100 * m['error_calibracion']:.1f} pp | {100 * m['pd_media']:.1f} % / {100 * m['p_media']:.1f} % | {tr} | "
            f"{m['dscr_bajo_1_en_tramo_bajo']} de {m['dscr_bajo_1']} |")


def main():
    t0 = time.time()
    print("cargando fichas…", flush=True)
    ent = Entrenar()
    val, test = cargar("validar"), cargar("test")
    print(f"entrenar {ent.n} · validar {len(val)} · test {len(test)} pymes calificables ({time.time() - t0:.0f} s)",
          flush=True)
    base = copy.deepcopy(SCORECARDS)
    log = []
    try:
        cfg_a, fac_a = ordenar(base, base, ent, val, False, log, "ronda A: pesos")
        cfg_b, fac_b = ordenar(cfg_a, base, ent, val, True, log, "ronda B: pesos y tramos")
        # la ronda B parte de A; topes y factores de tramos, siempre sobre lo de Marco
    finally:
        ent.cerrar()
    fs_ent = cargar("entrenar")
    verdades = verdades_perturbadas()

    def calibrar(cfg):
        gs = globales(fs_ent, cfg)
        alfa, beta = ajustar_pd([(g, f["v"]["p"]) for g, f in zip(gs, fs_ent) if g is not None])
        c = copy.deepcopy(cfg)
        c["calificacion"].update(calificacion_cmf(cfg, alfa, beta))
        return c

    candidatas = {"marco": base, "A": calibrar(cfg_a), "B": calibrar(cfg_b)}
    gs = {(k, n): globales(fs, c) for k, c in candidatas.items()
          for n, fs in (("entrenar", fs_ent), ("validar", val), ("test", test))}
    pobs = {"entrenar": fs_ent, "validar": val, "test": test}
    m = {(k, n): metricas(pobs[n], gs[(k, n)], candidatas[k]["calificacion"]) for (k, n) in gs}
    robusto = {}
    for k in ("A", "B"):
        dif = []
        for coefs in verdades:
            a = metricas(val, gs[("marco", "validar")], base["calificacion"], coefs)["auc_esperado"]
            b = metricas(val, gs[(k, "validar")], candidatas[k]["calificacion"], coefs)["auc_esperado"]
            dif.append(b - a)
        robusto[k] = dif
    # B solo si gana en validar y no pierde contra A en la mayoría de las verdades perturbadas
    b_sobre_a = sum(1 for x, y in zip(robusto["B"], robusto["A"]) if x > y)
    elegida = "B" if (m[("B", "validar")]["auc_esperado"] > m[("A", "validar")]["auc_esperado"]
                      and b_sobre_a > len(verdades) / 2) else "A"
    nueva = candidatas[elegida]
    fac = fac_b if elegida == "B" else {}
    nueva["calificacion"]["_calibracion"] = (
        f"calibrar.py (Danilo, 06-12): ronda {elegida}; PD ajustada a la verdad sintética con {ent.n} pymes; tramos "
        "donde la PD cruza 4,91 % (al día) y 22,93 % (mora 1-29) de la CMF B-1, genéricas sin garantía")

    os.makedirs(DIR, exist_ok=True)
    with open(os.path.join(DIR, "scorecards-calibrado.json"), "w", encoding="utf-8") as fh:
        json.dump(nueva, fh, ensure_ascii=False, indent=2)
    lista = cambios(base, nueva, fac)
    with open(os.path.join(DIR, "propuesta.json"), "w", encoding="utf-8") as fh:
        json.dump({"elegida": elegida, "cambios": [{"parametro": p, "antes": a, "despues": b} for p, a, b in lista]},
                  fh, ensure_ascii=False, indent=1)

    enc = ("| Población · modelo | AUC esperado | AUC con quién no pagó | Spearman PD | Error de calibración | "
           "PD media / real | Tramos | DSCR < 1 en tramo bajo |\n|---|---|---|---|---|---|---|---|")
    filas = "\n".join(fila(f"{n} · {k}", m[(k, n)]) for n in ("entrenar", "validar", "test")
                      for k in ("marco", "A", "B"))
    rob = "\n".join(
        f"- Ronda {k}: le gana al de Marco en {sum(1 for d in v if d > 0)} de {len(v)} verdades; diferencia de AUC "
        f"mínima {min(v):+.3f}, media {sum(v) / len(v):+.3f}, máxima {max(v):+.3f}." for k, v in robusto.items())
    txt = [
        "# Calibración del modelo de riesgo", "",
        f"Pymes calificables: {ent.n} para entrenar, {len(val)} para validar y {len(test)} para test (semillas 1001, "
        f"2002 y 3003). Verdad: `generar_poblacion.prob_no_pago`. Tardó {(time.time() - t0) / 60:.0f} min. "
        f"**Elegida: ronda {elegida}.**", "",
        "## Resultado", "", enc, filas, "",
        f"- **Techo**: el AUC esperado que tendría un modelo que conociera la probabilidad real de cada pyme: "
        f"{m[('marco', 'test')]['auc_techo']:.3f} en test. Nadie puede pasarlo con estos datos.",
        "- **AUC esperado**: chance de que una pyme que no paga quede con peor global que una que paga (0,5 = azar).",
        "- **AUC con quién no pagó**: lo mismo con el resultado sorteado (sí o no), como se mediría en la realidad.",
        "- **Error de calibración**: cuánto se equivoca la PD en promedio contra la probabilidad real, por grupo de PD.",
        "- **Tramos**: bajo = PD menor que la de un deudor al día según la CMF (4,91 %); alto = mayor que la de uno con "
        "1 a 29 días de mora (22,93 %).", "",
        "## ¿Depende de nuestra verdad?", "",
        f"Con {len(verdades)} verdades perturbadas (cada coeficiente ×0,5 a ×1,5), en validar:", rob,
        f"- La ronda B le gana a la A en {b_sobre_a} de {len(verdades)}.", "",
        "## Cambios propuestos", "", "| Parámetro | Marco | Calibrado |", "|---|---|---|",
        *[f"| {p} | {a} | {b} |" for p, a, b in lista], "",
        "## Bitácora del loop", "", "```", *log, "```", "",
    ]
    with open(os.path.join(DIR, "reporte.md"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(txt))
    print(enc)
    print(filas)
    print(rob)
    print(f"elegida: {elegida}; reporte en {os.path.join(DIR, 'reporte.md')}")


if __name__ == "__main__":
    main()
