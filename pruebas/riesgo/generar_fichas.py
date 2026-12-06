"""Decenas de miles de pymes sintéticas como fichas, sin llenar el disco (solo biblioteca estándar).

    python3 pruebas/riesgo/generar_fichas.py --semilla 1001 --n 40000 --salida pruebas/riesgo/calibracion/entrenar.pkl

Cada pyme se arma igual que en generar_poblacion.py (mismos rubros, alcances y verdad), se evalúa una vez, se guarda
su ficha (fichas.py) y su carpeta se borra al tiro. Corre en varios procesos; cada pyme sale de su propia semilla,
así que el resultado no depende de cuántos procesos haya.
"""
from __future__ import annotations

import argparse
import json
import os
import pickle
import random
import shutil
import sys
import tempfile
import time
from multiprocessing import Pool

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)

import fichas  # noqa: E402
import generar_poblacion as gp  # noqa: E402
import riesgo  # noqa: E402

LOTE = 250
_TMP = None
_CFG = None


def _iniciar(tmp_base):
    global _TMP, _CFG
    _TMP = tempfile.mkdtemp(prefix="fichas-", dir=tmp_base)
    gp.gen.SALIDA = _TMP
    _CFG = fichas.cfg_rapida()


def una(semilla, i):
    rnd = random.Random(semilla * 1_000_003 + i)
    nombres = list(gp.RUBROS)
    rubro = rnd.choices(nombres, weights=[gp.RUBROS[r]["peso"] for r in nombres])[0]
    p = gp.sortear_pyme(rnd, rubro)
    alcance, tipo = gp._elegir(rnd, gp.ALCANCES)
    pnp, dscr = gp.prob_no_pago(p)
    fac, _ = gp.factores(p)
    no_pago = rnd.random() < pnp
    slug = f"{rubro.replace('_', '-')}-g{semilla}-{i:06d}"
    indice = 100 + i % 800  # el RUT sintético sale del índice: se mantiene en el rango de 8 dígitos
    ajustes = {k: v for k, v in p.items() if k in gp.gen.BASE or k == "meses_t1"}
    carpeta = os.path.join(_TMP, slug)
    try:
        gp.gen.generar(slug, ajustes, indice)
        gp._parchar_rubro(carpeta, rubro)
        gp._escribir_banco(carpeta, indice, semilla=semilla * 7_000_003 + i)
        with open(os.path.join(carpeta, "pyme.json"), encoding="utf-8") as f:
            pyme = json.load(f)
        alc = [x for x in alcance if x in riesgo.FUENTES]
        exp = riesgo.armar_expediente(pyme, consentimiento={"alcance": alc, "aceptado_en": "x"}, corte=fichas.CORTE,
                                      usar_mocks=True, fixtures=_TMP)
        ficha = fichas.extraer(exp, _CFG)
    finally:
        shutil.rmtree(carpeta, ignore_errors=True)
    ficha["v"] = {"slug": slug, "rubro": rubro, "tipo_alcance": tipo, "p": pnp, "no_pago": no_pago, "dscr": dscr,
                  "fac": fac, "subdeclara": bool(p["subdeclara"])}
    return ficha


def lote(args):
    semilla, i0, i1 = args
    return [una(semilla, i) for i in range(i0, i1)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--semilla", type=int, required=True)
    ap.add_argument("--n", type=int, required=True)
    ap.add_argument("--salida", required=True)
    ap.add_argument("--procesos", type=int, default=5)
    ap.add_argument("--tmp", default=tempfile.gettempdir())
    a = ap.parse_args()
    t0 = time.time()
    tareas = [(a.semilla, i, min(a.n, i + LOTE)) for i in range(0, a.n, LOTE)]
    todas = []
    with Pool(a.procesos, initializer=_iniciar, initargs=(a.tmp,)) as pool:
        for k, res in enumerate(pool.imap(lote, tareas), start=1):
            todas.extend(res)
            if k % 10 == 0 or k == len(tareas):
                print(f"  {len(todas)}/{a.n} pymes ({time.time() - t0:.0f} s)", flush=True)
    os.makedirs(os.path.dirname(os.path.abspath(a.salida)), exist_ok=True)
    with open(a.salida, "wb") as f:
        pickle.dump({"semilla": a.semilla, "n": a.n, "fichas": todas}, f, protocol=pickle.HIGHEST_PROTOCOL)
    califican = sum(1 for f in todas if f["pasa"])
    print(f"{a.n} pymes en {a.salida} ({time.time() - t0:.0f} s); califican {califican}; "
          f"prob. media {sum(f['v']['p'] for f in todas) / len(todas):.1%}")


if __name__ == "__main__":
    main()
