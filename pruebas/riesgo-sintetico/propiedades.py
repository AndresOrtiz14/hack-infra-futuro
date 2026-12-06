"""Pruebas de propiedades sobre modules/riesgo con pymes sintéticas (no se guardan en el repo).

    python3 pruebas/riesgo-sintetico/propiedades.py

1. Determinismo: la misma pyme dos veces da el mismo resultado.
2. Monotonía: pedir más plata (todo lo demás igual) no debe subir el puntaje; vender más no debe bajarlo.
3. Fuzz: 200 pymes con perillas al azar; cuenta caídas y la distribución de semáforos.
"""
from __future__ import annotations

import json
import os
import random
import shutil
import sys
import tempfile
import traceback
from collections import Counter
from datetime import date

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import generar as G  # noqa: E402
from riesgo import FUENTES, armar_expediente, evaluar_pyme  # noqa: E402

TMP = tempfile.mkdtemp(prefix="riesgo-fuzz-")
G.SALIDA = TMP


def evaluar(c):
    G.generar(c)
    exp = armar_expediente({"rut": f"{c['rut']}-{c['dv']}", "razon_social": c["rz"], "slug": c["slug"]},
                           consentimiento={"alcance": list(FUENTES), "aceptado_en": "2026-12-05"},
                           corte=date(2026, 12, 6), usar_mocks=True, fixtures=TMP)
    return evaluar_pyme(exp)


def pyme(slug, **k):
    return G.base(slug=slug, rz=f"{slug.upper()} SPA", rut="76999000", dv="1", **k)


def main():
    salida = {}
    # 1. determinismo
    a, b = evaluar(pyme("det")), evaluar(pyme("det"))
    det = json.dumps(a["calificacion"], sort_keys=True) == json.dumps(b["calificacion"], sort_keys=True)
    salida["determinismo"] = det
    print("determinismo:", "OK" if det else "FALLA")

    # 2. monotonía
    filas = []
    for monto in (5e6, 10e6, 20e6, 40e6, 80e6, 160e6):
        ev = evaluar(pyme("mono-monto", monto=int(monto)))
        filas.append((int(monto), ev["calificacion"]["global"], ev["calificacion"]["semaforo"],
                      next((v["valor"] for v in ev["variables"] if v["codigo"] == "cobertura_cuota"), None)))
    print("\nmonto pedido -> global, semáforo, DSCR")
    for f in filas:
        print(f"  {f[0]/1e6:6.0f} M -> {f[1]}, {f[2]}, {round(f[3], 2)}")
    salida["monotonia_monto"] = filas
    salida["monotonia_monto_ok"] = all(filas[i][1] >= filas[i + 1][1] for i in range(len(filas) - 1))
    filas = []
    for ventas in (3e6, 6e6, 12e6, 24e6, 48e6):
        ev = evaluar(pyme("mono-ventas", ventas_mes=int(ventas), fijos=int(ventas * 0.25), ruido=0.0))
        filas.append((int(ventas), ev["calificacion"]["global"], ev["calificacion"]["semaforo"]))
    print("\nventas al mes -> global, semáforo (fijos = 25 % de las ventas, mismo crédito de 10 M)")
    for f in filas:
        print(f"  {f[0]/1e6:6.0f} M -> {f[1]}, {f[2]}")
    salida["monotonia_ventas"] = filas
    salida["monotonia_ventas_ok"] = all(filas[i][1] <= filas[i + 1][1] for i in range(len(filas) - 1))

    # 3. fuzz
    rnd = random.Random(20261206)
    sem, caidas, peores = Counter(), [], []
    for i in range(200):
        k = dict(ventas_mes=rnd.choice([1e6, 3e6, 8e6, 15e6, 40e6, 120e6]), costo_ventas=rnd.uniform(0.2, 1.1),
                 fijos=rnd.choice([0, 1e6, 3e6, 8e6]), monto=rnd.choice([None, 0, 2e6, 10e6, 50e6, 300e6]),
                 plazo=rnd.choice([None, 1, 6, 12, 36, 60, 120]), payku_vs_sii=rnd.uniform(0, 2),
                 declara_vs_real=rnd.uniform(0.4, 1.2), erp_vs_real=rnd.uniform(0, 2), compras_sin_erp=rnd.uniform(0, 0.6),
                 meses_activos=rnd.choice([1, 2, 5, 6, 12, 13]), cedido=rnd.uniform(0, 0.8), atraso_prov=rnd.uniform(0, 0.8),
                 tgr_deuda=rnd.choice([0, 0, 500_000, 20_000_000]), caja=rnd.choice([-2e6, 0, 1e6]),
                 deuda=rnd.choice([0, 5e6, 100e6]), cuota_vigente=rnd.choice([0, 200_000, 3_000_000]),
                 meses_cero=rnd.sample(range(13), rnd.choice([0, 0, 1, 4])), ruido=rnd.uniform(0, 0.4),
                 kyc_ok=rnd.random() > 0.1, semilla=i)
        k = {kk: (int(v) if isinstance(v, float) and kk in ("ventas_mes", "fijos", "monto", "caja", "deuda") else v)
             for kk, v in k.items()}
        try:
            ev = evaluar(pyme(f"fuzz-{i}", **k))
            s = ev["calificacion"]["semaforo"]
            sem[s] += 1
            g = ev["calificacion"]["global"]
            dscr = next((v["valor"] for v in ev["variables"] if v["codigo"] == "cobertura_cuota"), None)
            if s != "rojo" and dscr is not None and dscr < 0.5:
                peores.append({"i": i, "semaforo": s, "global": g, "dscr": round(dscr, 2),
                               "ventas_mes": k["ventas_mes"], "monto": k["monto"], "plazo": k["plazo"]})
        except Exception as e:  # noqa: BLE001
            caidas.append({"i": i, "error": f"{type(e).__name__}: {e}", "perillas": k,
                           "traza": traceback.format_exc().splitlines()[-3:]})
    print(f"\nfuzz 200 pymes: semáforos {dict(sem)}, caídas {len(caidas)}")
    for c in caidas[:10]:
        print("  CAÍDA", c["i"], c["error"], c["traza"][0].strip())
    print(f"  no rojas con DSCR < 0,5 (la cuota es más del doble de lo que deja el negocio): {len(peores)}")
    salida.update({"fuzz_semaforos": dict(sem), "fuzz_caidas": caidas, "fuzz_no_rojas_dscr_bajo": peores})
    with open(os.path.join(AQUI, "propiedades.json"), "w") as f:
        json.dump(salida, f, ensure_ascii=False, indent=1, default=str)
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == "__main__":
    main()
