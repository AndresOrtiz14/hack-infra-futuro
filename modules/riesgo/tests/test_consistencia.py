"""Propiedades de la estructura del modelo (0.5.0). Afirman relaciones, no resultados de una pyme:
1. invarianza a la escala y al orden de los registros;
2. monotonía: más carga de deuda no mejora la nota y no hay verde si la cuota no se cubre;
3. esconder una fuente o tener menos historia no sube la nota, y los meses sin historia no son ventas en 0.

    python3 -m unittest discover -s modules/riesgo/tests
"""
from __future__ import annotations

import copy
import os
import random
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import normalizar  # noqa: E402
from riesgo.obtencion.fuente import resultado  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
DINERO = {"amount", "amount_deposit", "amount_available", "fee", "monto_neto", "monto_exento", "total_neto",
          "total_purchases", "total_sales", "monto_total_factura", "Monto_total_vendido", "Monto total comprado",
          "Monto cedido", "monto_cedido", "monto_pagar", "iva_recuperable", "iva_uso_comun", "iva_no_recuperable",
          "monto_total", "venta_clp", "neto", "impuesto", "total", "costo", "monto", "saldo",
          "monto_solicitado", "deuda_financiera", "cuotas_vigentes_mes"}


def base():
    return riesgo.armar_expediente(PYME, consentimiento={"alcance": list(riesgo.FUENTES), "aceptado_en": "2026-12-05"},
                                   corte=date(2026, 12, 6), usar_mocks=True)


def escalar(x, k):
    if isinstance(x, dict):
        return {c: (_esc(v, k) if c in DINERO else escalar(v, k)) for c, v in x.items()}
    if isinstance(x, list):
        return [escalar(v, k) for v in x]
    return x


def _esc(v, k):
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, int):
        return v * k
    if isinstance(v, float):
        return v * k
    if isinstance(v, str):
        try:
            return str(int(round(float(v) * k)))
        except ValueError:
            return v
    return escalar(v, k)


def barajar(x, rnd):
    if isinstance(x, dict):
        return {c: barajar(v, rnd) for c, v in x.items()}
    if isinstance(x, list):
        y = [barajar(v, rnd) for v in x]
        rnd.shuffle(y)
        return y
    return x


def cal(exp):
    return riesgo.evaluar_pyme(exp)["calificacion"]


def recortar(exp, n):
    """Deja los últimos n meses cerrados (nov-2026 hacia atrás) en PK, FA y ERP."""
    meses, a, m = [], 2026, 11
    for _ in range(n):
        meses.append(f"{a}-{m:02d}")
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    ok = lambda f: f is None or str(f)[:7] in meses  # noqa: E731
    okp = lambda p: f"{str(p)[:4]}-{str(p)[4:6]}" in meses  # noqa: E731
    pk, erp, fa = (exp["fuentes"][k]["crudo"] for k in ("PK", "ERP", "FA"))
    pk["transacciones"] = [t for t in pk["transacciones"] if ok(t["created_at"])]
    pk["conciliaciones"] = [c for c in pk["conciliaciones"] if ok(c["created_at"])]
    for k in ("documentos", "pagos", "movimientos"):
        erp[k] = [x for x in erp[k] if ok(x.get("fecha"))]
    fa["resumen_mensual"]["data"]["data"] = [x for x in fa["resumen_mensual"]["data"]["data"] if okp(x["periodo"])]
    fa["docs_compra"]["data"]["facturas_compras"] = [x for x in fa["docs_compra"]["data"]["facturas_compras"]
                                                     if ok(x["fecha_documento"])]
    for k in [k for k in fa if k.startswith("boletas_") and not okp(k[8:])]:
        del fa[k]
    return exp


class TestInvarianza(unittest.TestCase):
    def test_escala_x10_no_cambia_la_calificacion(self):
        exp = base()
        for f in ("DEC", "ERP", "PK", "FA"):
            exp["fuentes"][f]["crudo"] = escalar(exp["fuentes"][f]["crudo"], 10)
        a, b = cal(base()), cal(exp)
        for k in ("global", "global_sin_tope", "tramo", "semaforo"):
            self.assertEqual(a[k], b[k], k)
        self.assertAlmostEqual(a["pd"], b["pd"], places=5)

    def test_orden_de_los_registros_no_cambia_nada(self):
        exp, rnd = base(), random.Random(1)
        for f in ("ERP", "PK", "FA", "CR"):
            exp["fuentes"][f]["crudo"] = barajar(exp["fuentes"][f]["crudo"], rnd)
        self.assertEqual(cal(base()), cal(exp))


class TestMonotonia(unittest.TestCase):
    def test_mas_monto_no_mejora_y_no_hay_verde_sin_cubrir_la_cuota(self):
        orden = {"verde": 0, "amarillo": 1, "rojo": 2}
        previo = None
        for monto in (3, 6, 10, 15, 20, 30, 45):
            exp = base()
            exp["fuentes"]["DEC"]["crudo"]["monto_solicitado"] = monto * 1_000_000
            ev = riesgo.evaluar_pyme(exp)
            c = ev["calificacion"]
            dist = next(v for v in ev["variables"] if v["codigo"] == "cobertura_cuota")["distribucion"]
            if previo:
                self.assertLessEqual(c["global"], previo["global"], monto)
                self.assertGreaterEqual(orden[c["semaforo"]], orden[previo["semaforo"]], monto)
            if dist and dist["prob"]["bajo_1"] > 0.5:
                self.assertEqual(c["semaforo"], "rojo", monto)
                self.assertLess(c["global"], 50, monto)
            previo = c


class TestDegradacion(unittest.TestCase):
    def test_esconder_una_fuente_no_sube_la_nota(self):
        completa = cal(base())["global"]
        for f in ("ERP", "PK", "CR"):
            exp = base()
            exp["fuentes"][f] = resultado(riesgo.VACIA, {}, motivo="prueba")
            c = cal(exp)
            if c["global"] is not None:
                self.assertLessEqual(c["global"], completa, f)

    def test_meses_sin_historia_no_son_ventas_en_cero(self):
        n = normalizar.normalizar(recortar(base(), 6))
        self.assertEqual(len(n["meses"]), 6)
        self.assertNotIn(0, n["fa"]["ventas_mes"].values())
        ev = riesgo.evaluar_pyme(recortar(base(), 6))
        t5 = next(d for d in ev["disparadores"] if d["id"] == "T5")
        self.assertFalse(t5["activo"])  # antes: "6 meses sin ventas"

    def test_menos_historia_baja_la_confianza(self):
        c12, c6 = cal(base()), cal(recortar(base(), 6))
        self.assertLess(c6["confianza_global"], c12["confianza_global"])


if __name__ == "__main__":
    unittest.main()
