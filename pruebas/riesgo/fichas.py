"""Fichas compactas de pymes para calibrar con decenas de miles sin llenar el disco (solo biblioteca estándar).

Una ficha guarda lo que el modelo necesita para puntuar y que **no** cambia con los pesos, castigos ni el piso:
por área y por variable (en el orden de scorecards.json) el valor, los puntos de su tramo, el factor de calidad y si
su falta castiga; y por área, las severidades de las dudas que la castigan. `global_rapido` repite paso a paso
scorecard.puntuar_area → castigos → calificacion.ajustar_areas → calificacion.primera, con los mismos redondeos.
`comprobar()` verifica que dé exactamente el mismo global que riesgo.evaluar_pyme, con pesos al azar.

    python3 pruebas/riesgo/fichas.py        # comprueba contra poblacion-entrenar
"""
from __future__ import annotations

import copy
import json
import os
import random
import sys
from datetime import date

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
sys.path.insert(0, os.path.join(RAIZ, "modules"))
sys.path.insert(0, AQUI)

import riesgo  # noqa: E402
from riesgo import compuertas, disparadores, normalizar, scorecard, variables  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402
from riesgo.faltantes import AREA_VARIAS, DATO_FALTANTE, SIEMPRE  # noqa: E402

CORTE = date(2026, 12, 6)
RAPIDO = {"n_sim": 100, "n_boot": 100}  # las distribuciones no cambian el global, la PD ni los tramos


def cfg_rapida(cfg=None):
    c = copy.deepcopy(cfg or SCORECARDS)
    c["estocastico"] = dict(c["estocastico"], **RAPIDO)
    return c


def extraer(exp, cfg=None):
    """La ficha de un expediente: {pasa, vars: [[(puntos, valor, calidad, castiga)] por área], pen: [[sev]], activos}."""
    cfg = cfg or cfg_rapida()
    n = normalizar.normalizar(exp)
    gates = compuertas.evaluar(n)
    if not gates["pasa"]:
        return {"pasa": False}
    vs = variables.calcular(n, cfg.get("estres"), cfg.get("estocastico"), variables.umbrales_coherencia(cfg))
    por = {v["codigo"]: v for v in vs}
    nombres = list(cfg["areas"])
    vars_, pen = [], [[] for _ in nombres]
    for a, ca in cfg["areas"].items():
        fila = []
        for codigo, cv in ca["variables"].items():
            v = por.get(codigo)
            if v is None or v["valor"] is None:
                fila.append((None, None, None, bool(v and v.get("falta_castiga"))))
            else:
                _, pts = scorecard.tramo(float(v["valor"]), cv["tramos"])
                fila.append((pts, float(v["valor"]), cfg["calidad"][v["calidad"]], False))
        vars_.append(fila)
    lista, filas_t = disparadores.evaluar_con_filas(n, por, n["estados"], cfg)
    for f in filas_t:
        if f["tipo"] == DATO_FALTANTE or f["area"] == AREA_VARIAS:
            continue
        pen[nombres.index(f["area"])].append("alta" if f["severidad"] == SIEMPRE else f["severidad"])
    return {"pasa": True, "vars": vars_, "pen": pen, "activos": [d["id"] for d in lista if d["activo"]]}


def compilar(cfg):
    areas = []
    for a, ca in cfg["areas"].items():
        ws = [cv["peso"] for cv in ca["variables"].values()]
        areas.append((ca["peso_global"], ws, sum(ws)))
    return {"areas": areas, "castigos": {k: float(cfg["castigos"][k]) for k in ("alta", "media", "baja")},
            "piso": (cfg["calificacion"].get("faltas") or {}).get("piso"), "cob_min": cfg["cobertura_minima"]}


def global_rapido(f, C, otros_puntos=None):
    """El global de la ficha con la configuración compilada. `otros_puntos` = (área, variable, fn(valor) → puntos)
    para probar otros tramos de una variable sin rehacer la ficha."""
    if not f["pasa"]:
        return None
    cast, num, den, peso_total, cob_sum = C["castigos"], 0.0, 0.0, 0, 0.0
    for ai, (W, ws, wt) in enumerate(C["areas"]):
        obt = maxi = pcd = calp = pcast = 0.0
        for vi, (pts, valor, q, castiga) in enumerate(f["vars"][ai]):
            w = ws[vi]
            if q is None:
                if castiga:
                    pcast += w
                continue
            if otros_puntos and otros_puntos[0] == ai and otros_puntos[1] == vi:
                pts = otros_puntos[2](valor)
            obt += pts * w
            maxi += 10 * w
            pcd += w
            calp += q * w
        cob = pcd / wt if wt else 0.0
        cal = calp / pcd if pcd else 0.0
        peso_total += W
        cob_sum += W * (round(1 - pcast / wt, 3) if wt else 1.0)
        if cob < C["cob_min"]:
            continue
        conf = round(cob * cal, 3)
        if conf <= 0:
            continue
        aj = round(max(0.0, round(100 * obt / maxi, 1) + sum(-cast[s] for s in f["pen"][ai])), 1)
        num += W * aj * conf
        den += W * conf
    if not den:
        return None
    g = gd = round(num / den, 1)
    cob = round(cob_sum / peso_total, 3)
    piso = C["piso"]
    if piso is not None and cob < 1:
        g = min(gd, round(cob * gd + (1 - cob) * piso, 1))
    return g


def cfg_al_azar(rnd, base=None):
    c = copy.deepcopy(base or SCORECARDS)
    for ca in c["areas"].values():
        ca["peso_global"] = round(ca["peso_global"] * rnd.uniform(0.5, 2), 2)
        for cv in ca["variables"].values():
            cv["peso"] = round(cv["peso"] * rnd.uniform(0.5, 2), 2)
    for k in ("alta", "media", "baja"):
        c["castigos"][k] = round(c["castigos"][k] * rnd.uniform(0.5, 2), 2)
    c["calificacion"]["faltas"]["piso"] = rnd.choice([20, 30, 40, 50, 60])
    return c


def comprobar(nombre="poblacion-entrenar", n_cfg=10):
    carpeta = os.path.join(AQUI, nombre)
    with open(os.path.join(carpeta, "verdad.json"), encoding="utf-8") as fh:
        verdad = json.load(fh)["pymes"]
    rnd = random.Random(1)
    cfgs = [cfg_rapida()] + [cfg_rapida(cfg_al_azar(rnd)) for _ in range(n_cfg)]
    malos = total = 0
    for t in verdad:
        with open(os.path.join(carpeta, t["slug"], "pyme.json"), encoding="utf-8") as fh:
            pyme = json.load(fh)
        alc = [x for x in t["alcance"] if x in riesgo.FUENTES]
        exp = riesgo.armar_expediente(pyme, consentimiento={"alcance": alc, "aceptado_en": "x"}, corte=CORTE,
                                      usar_mocks=True, fixtures=carpeta)
        f = extraer(exp)
        for c in cfgs:
            total += 1
            a = riesgo.evaluar_pyme(exp, c)["calificacion"]["global"]
            b = global_rapido(f, compilar(c))
            if a != b:
                malos += 1
                if malos <= 5:
                    print("distinto:", t["slug"], a, b)
    print(f"{total} comparaciones ({len(verdad)} pymes × {len(cfgs)} configuraciones): {malos} distintas")
    return malos


if __name__ == "__main__":
    sys.exit(1 if comprobar() else 0)
