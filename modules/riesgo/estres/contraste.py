"""Contraste final en la terminal: lee resultados.csv (no corre el modelo) e imprime tablas por columnas.

    python3 modules/riesgo/estres/contraste.py --resumen
    python3 modules/riesgo/estres/contraste.py --seccion precision --familia P04 --orden P_REAL --desc
    python3 modules/riesgo/estres/contraste.py --solo-fallas --limite 40

También escribe resultados/estres/contraste.txt (sin color).
"""
from __future__ import annotations

import argparse
import csv
import os
import re
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import verdad  # noqa: E402

RES = os.path.abspath(os.path.join(AQUI, "..", "resultados", "estres"))
ORDEN_AVISO = {"ninguno": 0, "informar": 1, "advertir": 2, "bloquear": 3, "": 0, None: 0}
UMBRAL_MALO = 0.20      # una pyme con P(no paga) real > 20 % en verde es un verde falso
BASE_V6 = "población 4004 (verdad logística): AUC 0,66 · Spearman 0,73 · consistencia 31/31 (panadería)"


def f(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def ok_precision(r):
    g, p = f(r["global"]), f(r["p_real"])
    if r.get("inv_fallas"):
        return False
    if g is None or p is None:
        return False
    if p > UMBRAL_MALO and r["semaforo"] == "verde":
        return False
    if p < 0.05 and r["tramo"] == "alto":
        return False
    return not r.get("cons_fallas")


def ok_guardrail(r):
    esp, obt = r["aviso_esperado"], r["aviso_obtenido"]
    if r["categoria"] in ("excepcion_sin_control", "incentivo_a_esconder"):
        return False
    if r["categoria"] == "distorsion_silenciosa":
        return False
    if esp == "ninguno":
        return ORDEN_AVISO[obt] <= 1
    return ORDEN_AVISO[obt] >= ORDEN_AVISO[esp]


def gemelos(filas):
    por_id = {r["id"]: r for r in filas}
    total = bien = 0
    for r in filas:
        de, mr = r.get("gemelo_de"), r.get("gemelo_mas_riesgoso")
        if not de or de not in por_id or not mr:
            continue
        a, b = r, por_id[de]
        ga, gb = f(a["global"]), f(b["global"])
        if ga is None or gb is None:
            continue
        total += 1
        if mr == "igual":
            bien += abs(ga - gb) <= 2
        else:
            riesgoso, otro = (a, b) if mr == a["id"] else (b, a)
            bien += f(riesgoso["global"]) < f(otro["global"])
    return bien, total


def auc(filas):
    xs = [(-(f(r["global"])), f(r["p_real"])) for r in filas if f(r["global"]) is not None and f(r["p_real"]) is not None]
    if len(xs) < 3:
        return None
    return verdad.auc_esperado([x for x, _ in xs], [p for _, p in xs])


def auc_dscr(filas):
    xs = [(-(f(r["dscr_mod"])), f(r["p_real"])) for r in filas if f(r["dscr_mod"]) is not None and f(r["p_real"]) is not None]
    return verdad.auc_esperado([x for x, _ in xs], [p for _, p in xs]) if len(xs) >= 3 else None


def fmt(x, d=2):
    if x is None or x == "":
        return "—"
    v = f(x)
    if v is None:
        return str(x)
    return f"{v:.{d}f}".replace(".", ",")


def tabla(cols, filas, color):
    anchos = [max(len(c), *(len(re.sub(r"\x1b\[[0-9;]*m", "", str(fl[i]))) for fl in filas)) if filas else len(c)
              for i, c in enumerate(cols)]
    lin = ["  ".join(c.ljust(a) for c, a in zip(cols, anchos)), "  ".join("─" * a for a in anchos)]
    for fl in filas:
        celdas = []
        for v, a in zip(fl, anchos):
            s = str(v)
            vis = len(re.sub(r"\x1b\[[0-9;]*m", "", s))
            celdas.append(s + " " * (a - vis))
        lin.append("  ".join(celdas))
    return "\n".join(lin)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seccion", choices=["precision", "guardrail"])
    ap.add_argument("--familia")
    ap.add_argument("--lote")
    ap.add_argument("--solo-fallas", action="store_true")
    ap.add_argument("--orden")
    ap.add_argument("--desc", action="store_true")
    ap.add_argument("--limite", type=int)
    ap.add_argument("--resumen", action="store_true")
    ap.add_argument("--sin-color", action="store_true")
    ap.add_argument("--csv", default="resultados", help="nombre del csv en resultados/estres (p. ej. tanda1)")
    a = ap.parse_args()
    color = not a.sin_color and sys.stdout.isatty()
    V, R, A, N = ("\x1b[32m", "\x1b[31m", "\x1b[33m", "\x1b[0m") if color else ("", "", "", "")
    filas = list(csv.DictReader(open(os.path.join(RES, f"{a.csv}.csv"), encoding="utf-8")))
    pre = [r for r in filas if r["seccion"] == "precision"]
    gua = [r for r in filas if r["seccion"] == "guardrail"]
    out = []
    out.append(f"CONTRASTE FINAL · V6 = modelo 0.5.2 (e6bf4a1) · {len(pre)} sets de precisión, {len(gua)} de guardrail")
    out.append(f"Línea base V6: {BASE_V6}")
    out.append("")
    # ---- resumen precisión ----
    fam_rows = []
    for fam in sorted({r["familia"] for r in pre}) + ["TOTAL"]:
        rs = pre if fam == "TOTAL" else [r for r in pre if r["familia"] == fam]
        verdes_falsos = sum(1 for r in rs if r["semaforo"] == "verde" and (f(r["p_real"]) or 0) > UMBRAL_MALO)
        malos = sum(1 for r in rs if (f(r["p_real"]) or 0) > UMBRAL_MALO)
        b, t = gemelos(rs)
        err = [abs(f(r["dscr_mod"]) - f(r["dscr_real"])) / max(0.05, f(r["dscr_real"])) for r in rs
               if f(r["dscr_mod"]) is not None and f(r["dscr_real"]) is not None]
        cons = sum(1 for r in rs if r.get("cons_fallas"))
        fam_rows.append([fam, len(rs), fmt(auc(rs)), fmt(auc_dscr(rs)),
                         fmt(verdad.spearman([-(f(r["global"])) for r in rs if f(r["global"]) is not None and f(r["p_real"]) is not None],
                                             [f(r["p_real"]) for r in rs if f(r["global"]) is not None and f(r["p_real"]) is not None])),
                         f"{malos}", f"{verdes_falsos}", f"{b}/{t}", fmt(sorted(err)[len(err) // 2] if err else None),
                         cons, sum(1 for r in rs if ok_precision(r))])
    out.append("PRECISIÓN contra la verdad estructural (AUC esperado con probabilidad real; DSCR solo = la línea base)")
    out.append(tabla(["FAM", "N", "AUC_GLOBAL", "AUC_DSCR", "SPEARMAN", "MALOS>20%", "VERDES_FALSOS", "GEMELOS_OK",
                      "ERR_DSCR_MED", "CONSIST_FALLA", "✓"], fam_rows, color))
    out.append("")
    # ---- resumen guardrail ----
    g_rows = []
    for fam in sorted({r["familia"] for r in gua}) + ["TOTAL"]:
        rs = gua if fam == "TOTAL" else [r for r in gua if r["familia"] == fam]
        cats = {}
        for r in rs:
            cats[r["categoria"]] = cats.get(r["categoria"], 0) + 1
        det = sum(1 for r in rs if r["aviso_esperado"] != "ninguno" and ORDEN_AVISO[r["aviso_obtenido"]] >= ORDEN_AVISO[r["aviso_esperado"]])
        n_esp = sum(1 for r in rs if r["aviso_esperado"] != "ninguno")
        exact = sum(1 for r in rs if r["aviso_obtenido"] == r["aviso_esperado"])
        g_rows.append([fam, len(rs), f"{det}/{n_esp}", f"{exact}/{len(rs)}", cats.get("excepcion_sin_control", 0),
                       cats.get("excepcion_controlada", 0), cats.get("distorsion_silenciosa", 0),
                       cats.get("incentivo_a_esconder", 0), cats.get("degradacion_correcta", 0), cats.get("sin_efecto", 0)])
    fp = [r for r in pre if ORDEN_AVISO[r["aviso_obtenido"]] >= 2]
    out.append("GUARDRAILS (prototipo fuera del modelo; G01–G09 para diseñar, G10 para validar)")
    out.append(tabla(["FAM", "N", "DETECTADOS", "AVISO_EXACTO", "EXC_SIN_CONTROL", "EXC_CONTROL", "DISTORSION",
                      "INCENTIVO_ESCONDER", "DEGRADA_BIEN", "SIN_EFECTO"], g_rows, color))
    out.append(f"Falsos positivos en precisión (advertir o bloquear en sets limpios): {len(fp)}/{len(pre)}"
               + (f" · {sorted({x.split(':')[0] for r in fp for x in r['avisos'].split('|') if x.endswith((':a', ':b'))})}" if fp else ""))
    if not a.resumen:
        sel = filas
        if a.seccion:
            sel = [r for r in sel if r["seccion"] == a.seccion]
        if a.familia:
            sel = [r for r in sel if r["familia"] == a.familia]
        if a.lote:
            sel = [r for r in sel if r["lote"] == a.lote]
        for sec in ("precision", "guardrail"):
            rs = [r for r in sel if r["seccion"] == sec]
            if not rs:
                continue
            okf = ok_precision if sec == "precision" else ok_guardrail
            if a.solo_fallas:
                rs = [r for r in rs if not okf(r)]
            if sec == "precision":
                cols = ["ID", "FAM", "LOTE", "CPLX", "GLOBAL", "TRAMO", "SEM", "PD", "P_REAL", "DSCR_MOD", "DSCR_REAL",
                        "TOPES", "DISPARADORES", "GEMELO", "✓/✗"]
                datos = [[r["id"], r["familia"], r["lote"], r["complejidad"], fmt(r["global"], 1), r["tramo"] or "—",
                          r["semaforo"] or "—", fmt(r["pd"], 3), fmt(r["p_real"], 3), fmt(r["dscr_mod"]),
                          fmt(r["dscr_real"]), r["topes"] or "—", (r["disparadores"] or "—")[:28],
                          (f"{r['gemelo_de']}→{r['gemelo_mas_riesgoso']}" if r["gemelo_de"] else "—"),
                          (V + "✓" + N) if okf(r) else (R + "✗" + N)] for r in rs]
            else:
                cols = ["ID", "FAM", "LOTE", "CPLX", "DEFECTOS", "CATEGORÍA", "ΔGLOBAL", "AVISO_ESPERADO",
                        "AVISO_OBTENIDO", "✓/✗"]
                datos = [[r["id"], r["familia"], r["lote"], r["complejidad"], (r["defectos"] or "—")[:40],
                          r["categoria"], fmt(r["delta_global"], 1), r["aviso_esperado"],
                          (A if r["aviso_obtenido"] != r["aviso_esperado"] else "") + r["aviso_obtenido"] + N,
                          (V + "✓" + N) if okf(r) else (R + "✗" + N)] for r in rs]
            if a.orden and a.orden in cols:
                k = cols.index(a.orden)
                datos.sort(key=lambda x: (f(str(x[k]).replace(",", ".")) is None,
                                          f(str(x[k]).replace(",", ".")) if f(str(x[k]).replace(",", ".")) is not None else str(x[k])),
                           reverse=a.desc)
            if a.limite:
                datos = datos[:a.limite]
            out.append("")
            out.append(f"{'PRECISIÓN' if sec == 'precision' else 'GUARDRAIL'} · {len(datos)} filas")
            out.append(tabla(cols, datos, color))
    texto = "\n".join(out)
    print(texto)
    with open(os.path.join(RES, "contraste.txt" if a.csv == "resultados" else f"contraste-{a.csv}.txt"), "w", encoding="utf-8") as fh:
        fh.write(re.sub(r"\x1b\[[0-9;]*m", "", texto) + "\n")


if __name__ == "__main__":
    main()
