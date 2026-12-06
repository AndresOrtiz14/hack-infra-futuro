"""Pruebas de la versión 0.4.0: variables como distribución (investigacion/distribuciones-estocasticas.md, prioridades
1 a 5). Desde la raíz:

    python3 -m unittest discover -s modules/riesgo/tests -v
"""
from __future__ import annotations

import copy
import os
import statistics
import sys
import time
import unittest
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import disparadores, estocastico, normalizar, variables  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402
from riesgo.entrevista import capacidad_pago, informe_capacidad  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
CONSENT = {"alcance": list(riesgo.FUENTES), "aceptado_en": "2026-12-05T20:00:00Z"}
EC = SCORECARDS["estocastico"]


def expediente_demo(**kw):
    return riesgo.armar_expediente(PYME, consentimiento=CONSENT, corte=date(2026, 12, 6), usar_mocks=True, **kw)


def por_codigo(vs):
    return {v["codigo"]: v for v in vs}


class TestMontecarlo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.n = normalizar.normalizar(cls.exp)
        cls.v = por_codigo(variables.calcular(cls.n, SCORECARDS["estres"], EC))
        cls.ev = riesgo.evaluar_pyme(cls.exp)

    def test_determinismo(self):
        otra = por_codigo(variables.calcular(copy.deepcopy(self.n), SCORECARDS["estres"], EC))
        self.assertEqual(otra["cobertura_cuota"]["distribucion"], self.v["cobertura_cuota"]["distribucion"])
        self.assertEqual(otra["ventas_cv_robusto"]["distribucion"], self.v["ventas_cv_robusto"]["distribucion"])
        ev2 = riesgo.evaluar_pyme(self.exp)
        self.assertEqual(ev2["estres"], self.ev["estres"])
        t1 = [f for f in self.ev["faltantes"] if f["disparador"] == "T1"][0]
        t1b = [f for f in ev2["faltantes"] if f["disparador"] == "T1"][0]
        self.assertEqual(t1["evidencia"], t1b["evidencia"])
        # otra semilla: otro resultado, pero dentro del error de simulación
        v7 = por_codigo(variables.calcular(self.n, SCORECARDS["estres"], dict(EC, semilla=7)))
        d, d7 = self.v["cobertura_cuota"]["distribucion"], v7["cobertura_cuota"]["distribucion"]
        self.assertEqual(d7["semilla"], 7)
        self.assertAlmostEqual(d["prob"]["bajo_1"], d7["prob"]["bajo_1"], delta=0.02)

    def test_forma_y_probabilidades(self):
        cob = self.v["cobertura_cuota"]
        d = cob["distribucion"]
        for k in ("metodo", "n_simulaciones", "semilla", "n_obs", "p10", "p50", "p90", "ic90", "prob", "estres"):
            self.assertIn(k, d)
        self.assertEqual(d["metodo"], "montecarlo_bloques")
        self.assertEqual(d["n_obs"], 12)
        self.assertEqual(d["n_simulaciones"], EC["n_sim"])
        self.assertEqual(d["semilla"], EC["semilla"])
        self.assertIsNone(cob["motivo_sin_distribucion"])
        for prob in (d["prob"], d["estres"]["prob"]):
            for p in prob.values():
                self.assertGreaterEqual(p, 0.0)
                self.assertLessEqual(p, 1.0)
            self.assertLessEqual(prob["bajo_1"], prob["bajo_1_25"])  # monótona
        self.assertLessEqual(d["p10"], d["p50"])
        self.assertLessEqual(d["p50"], d["p90"])
        # el valor puntual no cambia y cae dentro del intervalo
        self.assertAlmostEqual(cob["valor"], 0.8034522666842058)
        self.assertLess(d["ic90"][0], cob["valor"])
        self.assertGreater(d["ic90"][1], cob["valor"])
        # estrés: peor que la base
        self.assertGreaterEqual(d["estres"]["prob"]["bajo_1"], d["prob"]["bajo_1"])
        self.assertLess(d["estres"]["p50"], d["p50"])

    def test_estres_con_probabilidad_no_cambia_pasa(self):
        e = self.ev["estres"]
        d = self.ev["variables"][[v["codigo"] for v in self.ev["variables"]].index("cobertura_cuota")]["distribucion"]
        self.assertEqual(e["prob_bajo_1"], d["estres"]["prob"]["bajo_1"])
        self.assertEqual(e["prob_bajo_minimo"], d["estres"]["prob"]["bajo_1_2"])
        self.assertEqual(e["metodo_prob"], "montecarlo_bloques")
        self.assertFalse(e["pasa"])  # sigue decidido por el DSCR estresado puntual
        self.assertEqual(e["pasa"], e["dscr_estresado"] >= 1.2)
        sin = riesgo.evaluar.estres({"cobertura_cuota": {"valor": 2.0}, "cobertura_cuota_estresada": {"valor": 1.3}},
                                    SCORECARDS)
        self.assertTrue(sin["pasa"])
        self.assertIsNone(sin["prob_bajo_1"])

    def test_flujo_constante(self):
        # sin variación el DSCR es siempre el mismo: probabilidades 0 o 1
        d = estocastico.dscr_montecarlo([1_000_000] * 12, 900_000, dict(EC, n_sim=500))
        self.assertEqual(d["p10"], d["p90"])
        self.assertEqual(d["prob"], {"bajo_1": 0.0, "bajo_1_25": 1.0})

    def test_sin_meses_suficientes(self):
        n = copy.deepcopy(self.n)
        n["erp"]["meses_con_movimientos"] = 8
        v = por_codigo(variables.calcular(n, SCORECARDS["estres"], EC))
        self.assertIsNotNone(v["cobertura_cuota"]["valor"])  # el punto sigue
        self.assertIsNone(v["cobertura_cuota"]["distribucion"])
        self.assertIn("menos_de_12_meses", v["cobertura_cuota"]["motivo_sin_distribucion"])
        # sin cuota no hay DSCR ni distribución
        n2 = copy.deepcopy(self.n)
        n2["dec"]["monto_solicitado"] = None
        v2 = por_codigo(variables.calcular(n2, SCORECARDS["estres"], EC))
        self.assertIsNone(v2["cobertura_cuota"]["distribucion"])
        self.assertEqual(v2["cobertura_cuota"]["motivo_sin_distribucion"], "falta_flujo_o_cuota")
        self.assertIsNone(v2["ventas_equilibrio_cuota"]["valor"])
        # y la ficha y el informe lo toleran
        ev = {"variables": list(v.values())}
        self.assertIsNone(capacidad_pago(ev)["prob_no_cubre_cuota"])
        self.assertEqual([x["id"] for x in informe_capacidad(ev)], ["EQ-cuota"])

    def test_calificacion_no_cambia(self):
        c = self.ev["calificacion"]
        # 0.5.0: 66,4 -> 67,1 porque coherencia_con_sii suma en flujo de caja (la Panadería calza con el SII);
        # la distribución sigue sin cambiar el global, la PD ni el tramo.
        # 0.5.1: 67,1 -> 61,6 y PD 3,45 % -> 5,26 % por la calibración (castigo alta 10 -> 20 en sus dos dudas);
        # sigue medio y amarilla.
        self.assertEqual((c["global"], c["pd"], c["tramo"], c["semaforo"]), (61.6, 0.05257, "medio", "amarillo"))
        for nueva in ("ventas_cv_robusto", "ventas_equilibrio_cuota"):
            for a in SCORECARDS["areas"].values():
                self.assertNotIn(nueva, a["variables"])

    def test_menos_de_1_segundo(self):
        t = time.perf_counter()
        riesgo.evaluar_pyme(self.exp)
        self.assertLess(time.perf_counter() - t, 1.0)


class TestEquilibrio(unittest.TestCase):
    def test_caso_a_mano(self):
        # flujo antes de la deuda 600.000, ventas medias 10 M, margen 40 %, cuota 800.000:
        # DSCR = 1    -> 10 M + (800.000 − 600.000) / 0,4 = 10,5 M
        # DSCR = 1,25 -> 10 M + (1.000.000 − 600.000) / 0,4 = 11 M
        eq = estocastico.equilibrio_cuota(600_000, 10_000_000, 10_000_000, 0.4, 800_000)
        self.assertEqual(eq["ventas_necesarias"], {"dscr_1": 10_500_000, "dscr_1_25": 11_000_000})
        self.assertEqual(eq["brecha_vs_mediana"], {"dscr_1": 0.05, "dscr_1_25": 0.1})
        # con holgura la brecha es negativa
        eq2 = estocastico.equilibrio_cuota(1_200_000, 10_000_000, 10_000_000, 0.4, 800_000)
        self.assertLess(eq2["brecha_vs_mediana"]["dscr_1_25"], 0)
        self.assertIsNone(estocastico.equilibrio_cuota(600_000, 10_000_000, 10_000_000, 0.0, 800_000))

    def test_panaderia_reproduce_dscr(self):
        exp = expediente_demo()
        v = por_codigo(variables.calcular(normalizar.normalizar(exp), SCORECARDS["estres"], EC))
        eq = v["ventas_equilibrio_cuota"]["detalle"]
        cob = v["cobertura_cuota"]["valor"]
        cuota = eq["cuota_total"]
        # con las ventas de equilibrio, el flujo (lineal en el margen) da exactamente DSCR = 1
        flujo = cob * cuota
        self.assertAlmostEqual((flujo + (eq["ventas_necesarias"]["dscr_1"] - eq["ventas_media"]) *
                                eq["margen_contribucion"]) / cuota, 1.0, places=2)
        self.assertEqual(v["ventas_equilibrio_cuota"]["valor"], eq["ventas_necesarias"]["dscr_1"])
        self.assertGreater(eq["ventas_necesarias"]["dscr_1_25"], eq["ventas_necesarias"]["dscr_1"])

    def test_salidas_pyme_y_banco(self):
        exp = expediente_demo()
        ev = riesgo.evaluar_pyme(exp)
        import json
        ruta = os.path.join(os.path.dirname(__file__), "..", "..", "..", "demo", "fixtures", "pymes",
                            "panaderia-los-aromos", "respuestas-buenas.json")
        with open(ruta) as f:
            r = riesgo.aplicar_respuestas(ev, json.load(f), expediente=exp)
        informe = {x["id"]: x for x in r["salidas"]["pyme"]["informe"]}
        self.assertIn("necesitas vender", informe["EQ-cuota"]["texto"])
        self.assertIn("hoy vendes", informe["EQ-cuota"]["texto"])
        self.assertIn("de cada 100 escenarios", informe["MC-cuota"]["texto"])
        ficha = r["salidas"]["banco"]
        self.assertIsNotNone(ficha)
        cp = ficha["capacidad_pago"]
        self.assertIsNotNone(cp["prob_no_cubre_cuota"])
        self.assertIsNotNone(cp["equilibrio"]["ventas_necesarias"]["dscr_1"])


class TestRobustos(unittest.TestCase):
    def test_cv_robusto_vs_clasico_con_mes_extremo(self):
        x = [8_000_000, 8_500_000, 9_000_000, 8_800_000, 9_200_000, 8_700_000,
             9_100_000, 8_900_000, 8_600_000, 9_300_000, 8_400_000, 9_000_000]
        y = list(x)
        y[0] = x[0] * 3
        cv = lambda s: statistics.pstdev(s) / statistics.mean(s)  # noqa: E731
        self.assertGreater(cv(y) - cv(x), 0.3)  # el clásico salta
        self.assertLess(abs(estocastico.cv_robusto(y) - estocastico.cv_robusto(x)), 0.02)  # el robusto casi no
        self.assertAlmostEqual(estocastico.cv_robusto(x), 1.4826 * estocastico.mad(x) / statistics.median(x))

    def test_variable_cv_robusto(self):
        n = normalizar.normalizar(expediente_demo())
        v = por_codigo(variables.calcular(n, None, EC))
        cvr = v["ventas_cv_robusto"]
        self.assertIsNotNone(cvr["valor"])
        self.assertEqual(cvr["distribucion"]["metodo"], "bootstrap_bloques")
        lo, hi = cvr["distribucion"]["ic90"]
        self.assertLessEqual(lo, hi)
        # con menos de 6 meses con ventas: sin dato y sin distribución
        n2 = copy.deepcopy(n)
        for m in n2["meses"][:7]:
            n2["fa"]["ventas_mes"][m] = 0
        v2 = por_codigo(variables.calcular(n2, None, EC))["ventas_cv_robusto"]
        self.assertIsNone(v2["valor"])
        self.assertIsNone(v2["distribucion"])
        self.assertTrue(v2["motivo_sin_distribucion"])

    def test_t5_con_escala(self):
        n = normalizar.normalizar(expediente_demo())
        serie, _ = variables.serie_principal(n)
        vals = [serie[m] for m in n["meses"]]
        med, mad = statistics.median(vals), estocastico.mad(vals)
        ok, legible, _ = disparadores.t5(n, lambda c: 0 if c == "meses_sin_ventas" else None, {},
                                         SCORECARDS["disparadores"]["T5"])
        self.assertEqual(SCORECARDS["disparadores"]["T5"]["mad_escala"], 1.4826)
        self.assertIn("1,4826", legible)
        self.assertIn(disparadores._m(med + 3 * 1.4826 * mad), legible)
        # un mes justo entre el umbral sin escala y el con escala: no es atípico con 1,4826, sí con el MAD crudo
        n2 = copy.deepcopy(n)
        m0 = n["meses"][0]
        n2["fa"]["ventas_mes"][m0] = round(med + 3 * 1.2 * mad)
        c = dict(SCORECARDS["disparadores"]["T5"])
        activo_esc, _, _ = disparadores.t5(n2, lambda c: 0, {}, c)
        activo_crudo, _, _ = disparadores.t5(n2, lambda c: 0, {}, dict(c, mad_escala=1))
        self.assertFalse(activo_esc)
        self.assertTrue(activo_crudo)


class TestT1(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ev = riesgo.evaluar_pyme(expediente_demo())

    def test_t1_con_probabilidad(self):
        t1 = [d for d in self.ev["disparadores"] if d["id"] == "T1"][0]
        self.assertTrue(t1["activo"])  # se activa igual que antes
        self.assertEqual(t1["filas"], ["T1-2026-03-06"])
        self.assertIn("P(> 1,25)", t1["valor"])
        fila = [f for f in self.ev["faltantes"] if f["id"] == "T1-2026-03-06"][0]
        d = fila["evidencia"]["distribucion"]
        self.assertEqual(d["metodo"], "bootstrap_dias_payku")
        self.assertEqual(d["meses"], ["2026-03", "2026-04", "2026-05", "2026-06"])
        self.assertEqual(d["umbral"], 1.25)
        self.assertLessEqual(d["ic90"][0], d["punto"])
        self.assertGreaterEqual(d["ic90"][1], d["punto"])
        self.assertGreaterEqual(d["prob"]["sobre_1_1"], d["prob"]["sobre_1_25"])  # monótona
        self.assertGreater(d["prob_sobre_umbral"], 0.5)
        self.assertIn("IC 90 %", fila["evidencia"]["valor"])

    def test_t1_pocos_dias(self):
        dias = {"2026-03": [100_000, 120_000]}
        self.assertIsNone(estocastico.t1_bootstrap(dias, {"2026-03": 150_000}, ["2026-03"], [1.1, 1.25], EC))
        dias = {"2026-03": [119_000] * 10}  # 10 días iguales: cociente fijo 1,0
        d = estocastico.t1_bootstrap(dias, {"2026-03": 1_000_000}, ["2026-03"], [1.1, 1.25], EC)
        self.assertEqual(d["prob"], {"sobre_1_1": 0.0, "sobre_1_25": 0.0})
        self.assertAlmostEqual(d["punto"], 1.0)


if __name__ == "__main__":
    unittest.main()
