"""Corre el modelo de riesgo de Marco sobre la población sintética y mide qué tan bien ordena el riesgo.

    python3 pruebas/riesgo/generar_poblacion.py      # una vez, o si cambia el generador
    python3 pruebas/riesgo/validar_poblacion.py

Cada pyme pasa por el flujo completo, con la API pública de modules/riesgo, igual que la llamaría Danilo:
armar_expediente (con el alcance que dio la pyme) -> evaluar_pyme -> entrevista simulada ->
aplicar_respuestas (segunda calificación y filtro de calidad).

Escribe pruebas/riesgo/poblacion/resultados.csv (una fila por pyme) y pruebas/riesgo/poblacion/reporte.md.
No es una prueba que pase o falle: es para leer con Marco. La verdad del dataset es un supuesto nuestro
(ver generar_poblacion.prob_no_pago).
"""
from __future__ import annotations

import csv
import json
import os
import random
import sys
import traceback
import zlib
from collections import Counter, defaultdict
from datetime import date

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
# RIESGO_MODULOS: otra carpeta con el paquete `riesgo` (por ejemplo, una versión anterior) para comparar.
sys.path.insert(0, os.environ.get("RIESGO_MODULOS") or os.path.join(RAIZ, "modules"))
ETIQUETA = os.environ.get("RIESGO_ETIQUETA", "")
# RIESGO_SCORECARDS=ruta.json corre el modelo con otra configuración (p. ej. calibracion/scorecards-calibrado.json)
_RUTA_CFG = os.environ.get("RIESGO_SCORECARDS")
CFG = json.load(open(_RUTA_CFG, encoding="utf-8")) if _RUTA_CFG else None
sys.path.insert(0, AQUI)

import riesgo  # noqa: E402

POB = os.path.join(AQUI, "poblacion")
CORTE = date(2026, 12, 6)
COMPUERTAS = ("G1", "G2", "G3")


# ---------- entrevista simulada ----------

def simular_respuestas(ev, v):
    """Cómo responde la pyme a cada fila de la base. Supuesto: a la pyme con más problemas reales le cuesta
    más explicar sus dudas, y la que esconde ventas al SII suele contradecirse en T1 y T2."""
    rnd = random.Random(zlib.crc32(("entrevista-" + v["slug"]).encode()))
    per = v["perillas"]
    resp = []
    for f in ev["faltantes"]:
        d = f["disparador"]
        if d in COMPUERTAS:
            continue  # una compuerta no se arregla conversando
        if d == "T11":
            if rnd.random() < 0.8:
                ventas = per["ventas"]
                resp.append({"id": f["id"], "estado": "dato_aportado", "resumen": "declara el crédito en la llamada",
                             "datos": {"monto_solicitado": int(ventas * rnd.uniform(0.5, 2.0) / 100_000) * 100_000,
                                       "plazo_meses": rnd.choice([12, 24, 36]),
                                       "destino_fondos": "capital_de_trabajo"}})
            continue
        if d == "cobertura":
            if rnd.random() < 0.5:
                resp.append({"id": f["id"], "estado": "explicada", "resumen": "explica por qué falta el dato"})
            continue
        p_contra = 0.6 if (per["subdeclara"] and d in ("T1", "T2")) else 0.05 + 0.4 * v["prob_no_pago"]
        x = rnd.random()
        if x < 0.08:
            continue  # no contesta: queda sin_respuesta
        estado = "contradicha" if x < 0.08 + p_contra else "explicada"
        resp.append({"id": f["id"], "estado": estado, "resumen": f"respuesta simulada ({estado})"})
    return resp


# ---------- métricas (solo biblioteca estándar) ----------

def rangos(xs):
    orden = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(orden):
        j = i
        while j + 1 < len(orden) and xs[orden[j + 1]] == xs[orden[i]]:
            j += 1
        for k in range(i, j + 1):
            r[orden[k]] = (i + j) / 2 + 1
        i = j + 1
    return r


def spearman(a, b):
    if len(a) < 3:
        return None
    ra, rb = rangos(a), rangos(b)
    ma, mb = sum(ra) / len(ra), sum(rb) / len(rb)
    cov = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    va = sum((x - ma) ** 2 for x in ra) ** 0.5
    vb = sum((y - mb) ** 2 for y in rb) ** 0.5
    return cov / (va * vb) if va and vb else None


def auc(riesgo_modelo, positivos):
    """P(el modelo le pone más riesgo a una que no pagó que a una que pagó). 0,5 = al azar; 1 = perfecto."""
    pos = [s for s, y in zip(riesgo_modelo, positivos) if y]
    neg = [s for s, y in zip(riesgo_modelo, positivos) if not y]
    if not pos or not neg:
        return None
    gana = sum((p > n) + 0.5 * (p == n) for p in pos for n in neg)
    return gana / (len(pos) * len(neg))


def categoria(m):
    for pref in ("fila de severidad alta", "perfil rechazado", "compuertas caídas"):
        if m.startswith(pref):
            return pref
    return m.split(" (")[0] if m.startswith("fuente ") else m


def pct(x):
    return "—" if x is None else f"{x:.0%}"


def f2(x):
    return "—" if x is None else f"{x:.2f}"


def media(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


# ---------- correr ----------

def correr():
    with open(os.path.join(POB, "verdad.json"), encoding="utf-8") as f:
        verdad = json.load(f)["pymes"]
    filas, errores = [], []
    for v in verdad:
        try:
            with open(os.path.join(POB, v["slug"], "pyme.json"), encoding="utf-8") as f:
                pyme = json.load(f)
            alcance = [f for f in v["alcance"] if f in riesgo.FUENTES]  # un modelo anterior no conoce BA
            exp = riesgo.armar_expediente(pyme, consentimiento={"alcance": alcance,
                                                                "aceptado_en": "2026-12-05T20:00:00Z"},
                                          corte=CORTE, usar_mocks=True, fixtures=POB)
            ev = riesgo.evaluar_pyme(exp, CFG)
            resp = simular_respuestas(ev, v)
            r2 = riesgo.aplicar_respuestas(ev, resp, expediente=exp, scorecards=CFG)
        except Exception as e:  # una pyme que rompe el modelo es un hallazgo, no se esconde
            errores.append((v["slug"], f"{type(e).__name__}: {e}", traceback.format_exc(limit=3)))
            continue
        c1, c2 = ev["calificacion"], r2.get("calificacion") or {}
        filas.append({
            "slug": v["slug"], "rubro": v["rubro"], "alcance": v["tipo_alcance"],
            "prob_no_pago": v["prob_no_pago"], "no_pago": v["no_pago"], "dscr_real": v["dscr_real"],
            "subdeclara": v["perillas"]["subdeclara"],
            "estado1": ev["estado"], "global1": c1.get("global"), "pd1": c1.get("pd"), "tramo1": c1.get("tramo"),
            "semaforo1": c1.get("semaforo"),
            "compuertas_caidas": ",".join(g for g, d in ev["compuertas"].items() if not d.get("pasa")),
            "disparadores": ",".join(sorted((d["id"] for d in ev["disparadores"] if d["activo"]),
                                            key=lambda s: int(s[1:]))),
            "requiere_entrevista": ev["requiere_entrevista"], "n_respuestas": len(resp),
            "contradichas": sum(x["estado"] == "contradicha" for x in resp),
            "estado2": r2["estado"], "global2": c2.get("global"), "pd2": c2.get("pd"), "tramo2": c2.get("tramo"),
            "semaforo2": c2.get("semaforo"),
            "al_banco": bool(r2["filtro"]["pasa"]), "motivo_filtro": " | ".join(r2["filtro"]["motivos"]),
            "dscr_modelo": next((x["valor"] for x in ev["variables"] if x["codigo"] == "cobertura_cuota"), None),
        })
    return filas, errores


def reporte(filas, errores):
    L = []
    w = L.append
    n = len(filas)
    w("# Validación del modelo de riesgo con la población sintética\n")
    w(f"Modelo {riesgo.__dict__.get('VERSION_MODELO', '')}. {n} pymes corridas por el flujo completo; "
      f"{len(errores)} rompieron el modelo. Verdad = supuesto nuestro (`generar_poblacion.prob_no_pago`).\n")

    cal = [r for r in filas if r["estado1"] == "calificable"]
    w("## 1. ¿El puntaje ordena el riesgo?\n")
    w("Entre las pymes calificables en la primera calificación:\n")
    w(f"- **Calificables:** {len(cal)} de {n}. Sin calificación: {n - len(cal)} "
      f"(compuertas: {dict(Counter(c for r in filas for c in r['compuertas_caidas'].split(',') if c))}).")
    rho = spearman([r["pd1"] for r in cal], [r["prob_no_pago"] for r in cal])
    a = auc([-r["global1"] for r in cal], [r["no_pago"] for r in cal])
    w(f"- **Correlación entre la PD del modelo y la probabilidad real de no pagar** (Spearman): {f2(rho)}. "
      "1 = mismo orden; 0 = nada que ver.")
    w(f"- **AUC del puntaje global contra quién no pagó:** {f2(a)} "
      f"({sum(r['no_pago'] for r in cal)} no pagaron). 0,5 = al azar; sobre 0,7 ya separa.\n")

    w("**Por tramo de la primera calificación:**\n")
    w("| Tramo | Pymes | PD del modelo (media) | Prob. real de no pagar (media) | No pagaron |")
    w("|---|---|---|---|---|")
    for t in ("bajo", "medio", "alto"):
        g = [r for r in cal if r["tramo1"] == t]
        if g:
            w(f"| {t} | {len(g)} | {pct(media(r['pd1'] for r in g))} | {pct(media(r['prob_no_pago'] for r in g))} | "
              f"{sum(r['no_pago'] for r in g)} ({pct(sum(r['no_pago'] for r in g) / len(g))}) |")
    w("")

    w("## 2. Las incoherencias más grandes\n")
    w("Tramo bajo, pero con la probabilidad real de no pagar más alta:\n")
    w("| Pyme | Rubro | Global | PD modelo | Prob. real | DSCR real | DSCR modelo | Disparadores |")
    w("|---|---|---|---|---|---|---|---|")
    for r in sorted((r for r in cal if r["tramo1"] == "bajo"), key=lambda r: -r["prob_no_pago"])[:8]:
        w(f"| {r['slug']} | {r['rubro']} | {f2(r['global1'])} | {pct(r['pd1'])} | {pct(r['prob_no_pago'])} | "
          f"{f2(r['dscr_real'])} | {f2(r['dscr_modelo'])} | {r['disparadores'] or '—'} |")
    w("\nTramo alto, pero con la probabilidad real de no pagar más baja:\n")
    w("| Pyme | Rubro | Global | PD modelo | Prob. real | DSCR real | Disparadores |")
    w("|---|---|---|---|---|---|---|")
    altos = [r for r in cal if r["tramo1"] == "alto"]
    if not altos:
        w("| ninguna: ninguna pyme quedó en tramo alto | | | | | | |")
    for r in sorted(altos, key=lambda r: r["prob_no_pago"])[:8]:
        w(f"| {r['slug']} | {r['rubro']} | {f2(r['global1'])} | {pct(r['pd1'])} | {pct(r['prob_no_pago'])} | "
          f"{f2(r['dscr_real'])} | {r['disparadores'] or '—'} |")
    no_cubre = [r for r in cal if r["dscr_real"] < 1.0]
    w(f"\nPymes cuyo flujo real no cubre la cuota (DSCR real < 1): {len(no_cubre)}; de ellas en tramo bajo: "
      f"{sum(r['tramo1'] == 'bajo' for r in no_cubre)}, en verde: {sum(r['semaforo1'] == 'verde' for r in no_cubre)}.")
    con = [r["global1"] for r in cal if r["dscr_modelo"] is not None]
    sin = [r for r in cal if r["dscr_modelo"] is None]
    w(f"\nSin DSCR en el modelo (sin ERP o sin formulario): {len(sin)} calificables, con global medio "
      f"{f2(media(r['global1'] for r in sin))}, contra {f2(media(con))} de las que sí lo tienen. "
      f"Prob. real media: {pct(media(r['prob_no_pago'] for r in sin))} sin DSCR, "
      f"{pct(media(r['prob_no_pago'] for r in cal if r['dscr_modelo'] is not None))} con DSCR.\n")

    w("## 3. Por rubro\n")
    w("Si un rubro sale castigado sin tener más riesgo real, el modelo lo está confundiendo con su estructura "
      "(por ejemplo, gastos altos en servicios o un cliente grande en construcción).\n")
    w("| Rubro | Pymes | Calificables | Global medio | Prob. real media | En verde | Llegan al banco |")
    w("|---|---|---|---|---|---|---|")
    por = defaultdict(list)
    for r in filas:
        por[r["rubro"]].append(r)
    for rubro, g in sorted(por.items()):
        gc = [r for r in g if r["estado1"] == "calificable"]
        w(f"| {rubro} | {len(g)} | {len(gc)} | {f2(media(r['global1'] for r in gc))} | "
          f"{pct(media(r['prob_no_pago'] for r in g))} | {sum(r['semaforo1'] == 'verde' for r in g)} | "
          f"{sum(r['al_banco'] for r in g)} |")
    w("")

    w("## 4. Fuentes que faltan\n")
    w("| Fuentes autorizadas | Pymes | Calificables | Global medio | Prob. real media | Llegan al banco |")
    w("|---|---|---|---|---|---|")
    pa = defaultdict(list)
    for r in filas:
        pa[r["alcance"]].append(r)
    for k, g in sorted(pa.items()):
        gc = [r for r in g if r["estado1"] == "calificable"]
        w(f"| {k} | {len(g)} | {len(gc)} | {f2(media(r['global1'] for r in gc))} | "
          f"{pct(media(r['prob_no_pago'] for r in g))} | {sum(r['al_banco'] for r in g)} |")
    w("")

    w("## 5. Después de la entrevista y el filtro\n")
    grupos = {"llegan al banco": [r for r in filas if r["al_banco"]],
              "rechazadas en la entrevista": [r for r in filas if r["estado2"] == "rechazado"],
              "pasan la entrevista pero no el filtro": [r for r in filas
                                                         if r["estado2"] != "rechazado" and not r["al_banco"]]}
    w("| Grupo | Pymes | Prob. real media | No pagaron | Esconden ventas al SII |")
    w("|---|---|---|---|---|")
    for k, g in grupos.items():
        if g:
            w(f"| {k} | {len(g)} | {pct(media(r['prob_no_pago'] for r in g))} | "
              f"{sum(r['no_pago'] for r in g)} ({pct(sum(r['no_pago'] for r in g) / len(g))}) | "
              f"{sum(r['subdeclara'] for r in g)} |")
    banco = grupos["llegan al banco"]
    a2 = auc([-r["global2"] for r in banco if r["global2"] is not None],
             [r["no_pago"] for r in banco if r["global2"] is not None])
    w(f"\nAUC de la segunda calificación entre las que llegan al banco: {f2(a2)}.")
    motivos = Counter()
    for r in filas:
        if not r["al_banco"]:
            motivos.update({categoria(m) for m in r["motivo_filtro"].split(" | ")})
    w("\nMotivos para no llegar al banco (una pyme puede tener varios):\n")
    for m, c in motivos.most_common(6):
        w(f"- {m}: {c}")
    w("")

    w("## 6. Carteras que se alcanzan a armar\n")
    w("Pymes que llegan al banco, por rubro y tramo de la segunda calificación (mínimo 10 por cartera):\n")
    cart = Counter((r["rubro"], r["tramo2"]) for r in banco)
    w("| Rubro | Tramo | Pymes | ¿Cartera? |")
    w("|---|---|---|---|")
    for (rubro, t), c in sorted(cart.items()):
        w(f"| {rubro} | {t} | {c} | {'sí' if c >= 10 else 'no (CARTERA_MUY_CHICA)'} |")
    w("")

    if errores:
        w("## 7. Pymes que rompieron el modelo\n")
        for slug, msg, _ in errores:
            w(f"- `{slug}`: {msg}")
        w("")
    return "\n".join(L)


def main():
    if not os.path.exists(os.path.join(POB, "verdad.json")):
        sys.exit("Falta la población: python3 pruebas/riesgo/generar_poblacion.py")
    filas, errores = correr()
    sufijo = f"-{ETIQUETA}" if ETIQUETA else ""
    with open(os.path.join(POB, f"resultados{sufijo}.csv"), "w", newline="", encoding="utf-8") as f:
        if filas:
            wr = csv.DictWriter(f, fieldnames=list(filas[0]))
            wr.writeheader()
            wr.writerows(filas)
    texto = reporte(filas, errores)
    with open(os.path.join(POB, f"reporte{sufijo}.md"), "w", encoding="utf-8") as f:
        f.write(texto + "\n")
    print(texto)
    for slug, _, tb in errores[:3]:
        print(f"\n--- {slug}\n{tb}")


if __name__ == "__main__":
    main()
