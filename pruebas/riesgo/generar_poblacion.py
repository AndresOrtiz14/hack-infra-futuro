"""Población sintética para validar el modelo de riesgo de Marco (modules/riesgo) como un todo.

    python3 pruebas/riesgo/generar_poblacion.py          # 150 pymes en pruebas/riesgo/poblacion/
    python3 pruebas/riesgo/validar_poblacion.py          # corre el modelo y escribe el reporte

Complementa generar_sinteticas.py (Andrés): allá cada pyme prueba una regla; acá hay una población
con varios rubros, problemas mezclados, fuentes que faltan y un resultado conocido (pagó o no pagó).
Así se puede medir si el puntaje ordena bien el riesgo, no solo si cada regla se dispara.

Usa el mismo `generar()` de generar_sinteticas.py, así que los archivos tienen la forma exacta que lee
armar_expediente con USE_MOCKS. Datos ficticios. Semilla fija: misma salida cada vez.

La "verdad" (probabilidad de no pagar y si pagó) sale de una regla nuestra, escrita abajo en
`prob_no_pago`, a partir de lo que de verdad le pasa a la pyme (no de lo que ve el modelo). Es un supuesto
razonable de analista, no un dato real: sirve para encontrar incoherencias grandes, no para calibrar.
"""
from __future__ import annotations

import json
import math
import os
import random
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import generar_sinteticas as gen  # noqa: E402

# Por defecto la población de 150 del reporte. calibrar.py arma otras con otra semilla y otra carpeta:
#   python3 pruebas/riesgo/generar_poblacion.py --semilla 7 --n 400 --salida pruebas/riesgo/poblacion-entrenar
SALIDA = os.path.join(AQUI, "poblacion")
SEMILLA = 20261206
N = 150

# Rubros: lo que cambia por la naturaleza del negocio. Cada tupla es (media, desviación).
# Códigos de actividad del SII, referenciales: el modelo 0.4.0 no los usa para puntuar.
RUBROS = {
    "almacen": {"peso": 30, "actividad": ("471100", "VENTA AL POR MENOR EN COMERCIOS DE ALIMENTOS"),
                "ventas": 5_000_000, "compras": (0.70, 0.04), "gastos": (0.17, 0.03), "ruido": (0.05, 0.015),
                "ratio_pk": (0.45, 0.12), "concentrado": 0.05, "cedido": 0.03},
    "panaderia": {"peso": 25, "actividad": ("107100", "ELABORACION DE PRODUCTOS DE PANADERIA Y PASTELERIA"),
                  "ventas": 7_000_000, "compras": (0.45, 0.05), "gastos": (0.30, 0.04), "ruido": (0.06, 0.02),
                  "ratio_pk": (0.55, 0.12), "concentrado": 0.05, "cedido": 0.05},
    "ferreteria": {"peso": 25, "actividad": ("475200", "VENTA AL POR MENOR DE ARTICULOS DE FERRETERIA"),
                   "ventas": 10_000_000, "compras": (0.63, 0.04), "gastos": (0.20, 0.04), "ruido": (0.08, 0.025),
                   "ratio_pk": (0.60, 0.12), "concentrado": 0.15, "cedido": 0.10},
    "restaurante": {"peso": 25, "actividad": ("561000", "ACTIVIDADES DE RESTAURANTES Y DE SERVICIO MOVIL DE COMIDAS"),
                    "ventas": 8_000_000, "compras": (0.36, 0.04), "gastos": (0.42, 0.05), "ruido": (0.10, 0.03),
                    "ratio_pk": (0.65, 0.12), "concentrado": 0.0, "cedido": 0.0},
    "servicios_ti": {"peso": 25, "actividad": ("620200", "ACTIVIDADES DE CONSULTORIA DE INFORMATICA"),
                     "ventas": 9_000_000, "compras": (0.12, 0.04), "gastos": (0.58, 0.06), "ruido": (0.12, 0.035),
                     "ratio_pk": (0.35, 0.12), "concentrado": 0.70, "cedido": 0.15},
    "construccion": {"peso": 20, "actividad": ("433000", "TERMINACION Y ACABADO DE EDIFICIOS"),
                     "ventas": 14_000_000, "compras": (0.55, 0.05), "gastos": (0.25, 0.04), "ruido": (0.18, 0.04),
                     "ratio_pk": (0.25, 0.08), "concentrado": 0.60, "cedido": 0.40},
}

# Qué fuentes autoriza la pyme. Muchas pymes reales no cobran por Payku o no tienen ERP. BA = banco por Fintoc
# (desde el modelo 0.5.0; validar_poblacion lo saca del alcance si el modelo que corre no lo conoce).
ALCANCES = [
    (0.45, ["DEC", "KYC", "ERP", "PK", "FA", "CR", "BA"], "todas"),
    (0.15, ["DEC", "KYC", "ERP", "PK", "FA", "CR"], "sin_banco"),
    (0.15, ["DEC", "KYC", "ERP", "FA", "CR", "BA"], "sin_payku"),
    (0.10, ["DEC", "KYC", "PK", "FA", "CR", "BA"], "sin_erp"),
    (0.08, ["DEC", "KYC", "FA", "CR", "BA"], "solo_banco"),
    (0.07, ["DEC", "KYC", "ERP", "FA", "CR"], "sin_payku_ni_banco"),
]

TASA_MENSUAL = 0.015  # para la cuota del crédito nuevo en la regla de la verdad


def _n(rnd, media_desv, lo=0.0, hi=1.0):
    m, d = media_desv
    return min(hi, max(lo, rnd.gauss(m, d)))


def _elegir(rnd, opciones):
    x, acum = rnd.random(), 0.0
    for prob, *resto in opciones:
        acum += prob
        if x < acum:
            return resto
    return opciones[-1][1:]


def cuota(monto, plazo, tasa=TASA_MENSUAL):
    if not monto or not plazo:
        return 0
    return monto * tasa / (1 - (1 + tasa) ** -plazo)


def sortear_pyme(rnd, rubro):
    r = RUBROS[rubro]
    ventas = int(r["ventas"] * math.exp(rnd.gauss(0, 0.45)))
    compras = _n(rnd, r["compras"], 0.05, 0.92)
    gastos = _n(rnd, r["gastos"], 0.05, 0.75)
    p = {
        "ventas": ventas,
        "compras": round(compras, 3),
        "costo": round(min(0.97, compras + rnd.uniform(0.02, 0.05)), 3),
        "gastos": round(gastos, 3),
        "ruido": round(_n(rnd, r["ruido"], 0.02, 0.35), 3),
        "ratio_pk": round(_n(rnd, r["ratio_pk"], 0.08, 0.95), 3),
        "tendencia": round(min(0.40, max(-0.50, rnd.gauss(0.05, 0.15))), 3),
        "caida_trimestre": 1.0,
        "n_meses": 13,
        "deuda": 0, "cuota": 0,
        "kyc_ok": rnd.random() > 0.04,
        "socio_sancionado": rnd.random() < 0.04,
        "prob_atraso": 0.0,
        "erp_omite_compras": rnd.random() < 0.08,
        "tgr_deuda": 0,
        "cedido": 0.0,
        "saldo_banco": int(ventas * rnd.uniform(0.1, 1.5)),
        "meses_t1": set(),
    }
    x = rnd.random()
    p["n_meses"] = 13 if x < 0.80 else rnd.randint(8, 12) if x < 0.92 else rnd.randint(6, 7) if x < 0.97 else rnd.randint(4, 5)
    if rnd.random() < 0.10:
        p["caida_trimestre"] = round(rnd.uniform(0.5, 0.85), 3)
    if rnd.random() < 0.30:
        p["prob_atraso"] = round(rnd.uniform(0.1, 0.6), 3)
    if rnd.random() < 0.10:
        p["tgr_deuda"] = int(ventas * rnd.uniform(0.1, 0.6))
    if rnd.random() < r["cedido"]:
        p["cedido"] = round(rnd.uniform(0.15, 0.6), 3)
    if rnd.random() < r["concentrado"]:
        top = rnd.uniform(0.45, 0.80)
        resto = 1 - top
        p["clientes"] = (round(top, 3), round(resto * 0.45, 3), round(resto * 0.35, 3), round(resto * 0.20, 3))
    # Flujo mensual aproximado antes de deuda; la deuda vigente se mide contra él.
    flujo = ventas * (1 - p["costo"] - p["gastos"])
    if rnd.random() < 0.45 and flujo > 0:
        p["cuota"] = int(flujo * rnd.uniform(0.10, 0.90))
        p["deuda"] = int(p["cuota"] * rnd.uniform(18, 36))
    # Formulario: monto, plazo y destino (6 % no lo llena: T11).
    if rnd.random() < 0.06:
        p.update(monto=None, plazo=None, destino=None)
    else:
        p.update(monto=int(ventas * rnd.uniform(0.5, 3.0) / 100_000) * 100_000,
                 plazo=rnd.choice([12, 18, 24, 36]),
                 destino=rnd.choice(["capital_de_trabajo", "capital_de_trabajo", "inversion", "refinanciar"]))
    # Subdeclaración al SII (8 %): cobra por Payku más de lo que declara en varios meses.
    p["subdeclara"] = rnd.random() < 0.08
    if p["subdeclara"]:
        meses = [(2026, m) for m in range(1, 12)]
        p["meses_t1"] = set(rnd.sample(meses, rnd.randint(6, 11)))
    return p


# La verdad del dataset: probabilidad de no pagar el crédito nuevo en 12 meses. z = base + Σ coef × factor.
# Regla nuestra, independiente del modelo de Marco (no usa sus tramos ni pesos). calibrar.py la perturba (coeficientes
# ×0,5 a ×1,5) para ver que lo que se ajusta no dependa de estos números exactos.
COEFS = {
    "base": -3.0,
    "dscr": 1.8,            # el flujo no alcanza para las cuotas
    "tendencia": 2.5,       # ventas que caen
    "caida": 1.2,           # caída reciente
    "ruido": 4.0,           # ventas inestables
    "atraso": 1.5,          # paga tarde a sus proveedores
    "tgr": 0.7,             # deuda con Tesorería
    "cedido": 1.0,          # vende sus facturas a factoring
    "subdeclara": 1.5,      # esconde ventas al SII
    "omite_compras": 1.0,   # deuda que no registra
    "historia": 0.6,        # poca historia
    "sancion": 1.2,         # socio sancionado por la CMF
    "concentracion": 0.8,   # depende de un cliente
    "caja": -0.4,           # colchón de caja
}


def factores(p):
    """Los factores de riesgo de la pyme (sin coeficientes) y su DSCR real."""
    flujo = p["ventas"] * (1 - p["costo"] - p["gastos"])
    servicio = p["cuota"] + cuota(p["monto"], p["plazo"])
    dscr = flujo / servicio if servicio > 0 else 3.0
    top1 = (p.get("clientes") or gen.BASE["clientes"])[0]
    return {
        "dscr": min(2.0, max(0.0, 1.25 - dscr)),
        "tendencia": max(0.0, -p["tendencia"]),
        "caida": 1 - p["caida_trimestre"],
        "ruido": max(0.0, p["ruido"] - 0.05),
        "atraso": p["prob_atraso"],
        "tgr": float(p["tgr_deuda"] > 0),
        "cedido": p["cedido"],
        "subdeclara": float(p["subdeclara"]),
        "omite_compras": float(p["erp_omite_compras"]),
        "historia": float(p["n_meses"] < 12),
        "sancion": float(p["socio_sancionado"]),
        "concentracion": max(0.0, top1 - 0.40) / 0.60,
        "caja": min(1.5, p["saldo_banco"] / max(1, p["ventas"])),
    }, dscr


def prob_no_pago(p, coefs=None):
    c = coefs or COEFS
    f, dscr = factores(p)
    z = c["base"] + sum(c[k] * x for k, x in f.items())
    return 1 / (1 + math.exp(-z)), dscr


def _parchar_rubro(carpeta, rubro):
    """generar() escribe todo como comercio; acá se le pone el rubro y la actividad."""
    codigo, nombre = RUBROS[rubro]["actividad"]

    def editar(nombre_archivo, fn):
        ruta = os.path.join(carpeta, nombre_archivo)
        with open(ruta, encoding="utf-8") as f:
            d = json.load(f)
        fn(d["crudo"])
        with open(ruta, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, indent=1)

    editar("dec.json", lambda c: c.update(rubro=rubro))

    def fa(c):
        c["actividades"]["data"]["actividades"] = [{"codigo": codigo, "descripcion": nombre}]
        c["carpeta_tributaria"]["data"]["Datos del Contribuyente"]["Actividades Económicas"] = {
            codigo: nombre, "Giro": rubro.upper()}
    editar("fa.json", fa)
    editar("erp.json", lambda c: c["empresa"].update(actividad=codigo))


def _escribir_banco(carpeta, indice, semilla=None):
    """ba.json con la forma de Fintoc, armado desde lo que ya generó generar(): los depósitos de Payku, el resto de
    las ventas reales (transferencias y efectivo) y los egresos del ERP. Como las ventas son las reales, la pyme
    que esconde ventas al SII se ve en el banco."""
    def leer(nombre):
        with open(os.path.join(carpeta, nombre), encoding="utf-8") as f:
            return json.load(f)
    erp, pk = leer("erp.json")["crudo"], leer("pk.json")["crudo"]
    rnd = random.Random(SEMILLA + indice if semilla is None else semilla)
    movs, k = [], 0

    def mov(fecha, monto, descripcion, tipo="transfer", remitente=None):
        nonlocal k
        k += 1
        movs.append({"id": f"mov_{indice}_{k}", "object": "movement", "amount": int(monto), "currency": "CLP",
                     "description": descripcion, "post_date": f"{fecha}T00:00:00.000Z", "transaction_date": fecha,
                     "type": tipo, "pending": False, "comment": None, "document_number": None, "reference_id": None,
                     "transfer_id": None, "recipient_account": None,
                     "sender_account": ({"holder_id": "76.000.000-0", "holder_name": remitente, "number": "****0000",
                                         "institution": None} if remitente else None)})
    payku_mes = {}
    for c in pk.get("conciliaciones") or []:
        for t in c.get("transaction") or []:
            mov(t["deposit_date"], t["amount_deposit"], "ABONO PAYKU SPA", remitente="PAYKU SPA")
            mes = t["deposit_date"][:7]
            payku_mes[mes] = payku_mes.get(mes, 0) + int(t["amount"])
    for m in erp.get("movimientos") or []:
        if m.get("cuenta") != "banco":
            continue
        fecha, mes = m["fecha"], m["fecha"][:7]
        if m["concepto"] == "ventas del mes":
            resto = max(0, m["monto"] - payku_mes.get(mes, 0))
            efectivo = int(resto * rnd.uniform(0.2, 0.5))
            mov(fecha[:8] + "14", efectivo, "DEPOSITO EN EFECTIVO", tipo="deposit")
            mov(fecha, resto - efectivo, "TRANSFERENCIA DE CLIENTES", remitente="VARIOS CLIENTES")
        else:
            mov(fecha, m["monto"], m["concepto"].upper(), tipo="other")
    saldo = next((c["saldo"] for c in erp.get("cuentas") or [] if c["id"] == "banco"), 0)
    datos = {"cuentas": [{"id": f"acc_{indice}", "type": "checking_account", "currency": "CLP", "number": "****4321",
                          "balance": {"available": saldo, "current": saldo, "limit": 0}}],
             "movimientos": sorted(movs, key=lambda x: x["post_date"]), "truncado": False}
    desde = min((x["transaction_date"] for x in movs), default=None)
    with open(os.path.join(carpeta, "ba.json"), "w", encoding="utf-8") as f:
        json.dump(gen.resultado(gen.CONECTADA, datos, desde=desde, hasta="2026-11-30"), f, ensure_ascii=False, indent=1)


def main():
    global SALIDA, SEMILLA, N
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--semilla", type=int, default=SEMILLA)
    ap.add_argument("--n", type=int, default=N)
    ap.add_argument("--salida", default=SALIDA)
    a = ap.parse_args()
    SALIDA, SEMILLA, N = os.path.abspath(a.salida), a.semilla, a.n
    rnd = random.Random(SEMILLA)
    gen.SALIDA = SALIDA
    os.makedirs(SALIDA, exist_ok=True)
    nombres = list(RUBROS)
    pesos = [RUBROS[r]["peso"] for r in nombres]
    verdad = []
    for i in range(1, N + 1):
        rubro = rnd.choices(nombres, weights=pesos)[0]
        p = sortear_pyme(rnd, rubro)
        alcance, tipo_alcance = _elegir(rnd, ALCANCES)
        pnp, dscr = prob_no_pago(p)
        no_pago = rnd.random() < pnp
        # con otra semilla el slug la lleva: el ruido de generar() sale del slug y así no se repite entre poblaciones
        marca = "" if SEMILLA == 20261206 else f"s{SEMILLA}-"
        slug = f"{rubro.replace('_', '-')}-{marca}{i:03d}"
        ajustes = {k: v for k, v in p.items() if k in gen.BASE or k == "meses_t1"}
        gen.generar(slug, ajustes, 100 + i)
        _parchar_rubro(os.path.join(SALIDA, slug), rubro)
        _escribir_banco(os.path.join(SALIDA, slug), 100 + i)
        verdad.append({
            "slug": slug, "rubro": rubro, "alcance": alcance, "tipo_alcance": tipo_alcance,
            "prob_no_pago": round(pnp, 4), "no_pago": no_pago, "dscr_real": round(dscr, 3),
            "perillas": {k: (sorted(f"{a}-{m:02d}" for a, m in v) if k == "meses_t1" else v)
                         for k, v in p.items()},
        })
    with open(os.path.join(SALIDA, "verdad.json"), "w", encoding="utf-8") as f:
        json.dump({"semilla": SEMILLA, "n": N, "corte": gen.CORTE.isoformat(), "pymes": verdad},
                  f, ensure_ascii=False, indent=1)
    tasa = sum(v["no_pago"] for v in verdad) / N
    print(f"{N} pymes en {SALIDA}; no pagan {tasa:.0%} (prob. media {sum(v['prob_no_pago'] for v in verdad) / N:.1%})")


if __name__ == "__main__":
    main()
