"""Pruebas de la versión 0.3.0: variables de analista (EBITDA, DPO, DSCR completo, estrés, PTVG…), tabla de la CMF,
pérdida esperada, indicadores estándar y 5 C. Desde la raíz:

    python3 -m unittest discover -s modules/riesgo/tests -v
"""
from __future__ import annotations

import copy
import os
import statistics
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import calificacion, estandar, normalizar, variables  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
CONSENT = {"alcance": list(riesgo.FUENTES), "aceptado_en": "2026-12-05T20:00:00Z"}


def expediente_demo(**kw):
    return riesgo.armar_expediente(PYME, consentimiento=CONSENT, corte=date(2026, 12, 6), usar_mocks=True, **kw)


def por_codigo(vs):
    return {v["codigo"]: v for v in vs}


class TestVariablesNuevas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.n = normalizar.normalizar(cls.exp)
        cls.v = por_codigo(variables.calcular(cls.n))

    def calc(self, **cambios):
        n = copy.deepcopy(self.n)
        for ruta, valor in cambios.items():
            fuente, campo = ruta.split("__")
            n[fuente][campo] = valor
        return por_codigo(variables.calcular(n))

    def test_clase_egreso(self):
        c = normalizar.clase_egreso
        self.assertEqual(c("cuota leasing horno"), "financiero")
        self.assertEqual(c("IVA y PPM"), "impuesto")
        self.assertEqual(c("Compras"), "compra")
        self.assertEqual(c("remuneraciones"), "operativo")
        self.assertIsNone(c(None))

    def test_ebitda_proxy(self):
        erp = self.n["erp"]
        ventas, costo = sum(erp["ventas_mes"].values()), sum(erp["costo_mes"].values())
        gastos = sum(erp["gastos_operativos_mes"].values())
        ebitda = ventas - costo - gastos
        self.assertAlmostEqual(self.v["ebitda_mes"]["valor"], ebitda / 12)
        self.assertAlmostEqual(self.v["margen_ebitda"]["valor"], ebitda / ventas)
        self.assertEqual(self.v["margen_ebitda"]["calidad"], "derivado")
        # remuneraciones + arriendo + servicios; sin compras, impuestos ni la cuota del leasing
        self.assertEqual(gastos / 12, 2_300_000 + 1_100_000 + 450_000)

    def test_ebitda_sin_clasificar_no_es_cero(self):
        v = self.calc(erp__gastos_operativos_mes=None)
        self.assertIsNone(v["ebitda_mes"]["valor"])
        self.assertEqual(v["margen_ebitda"]["motivo_sin_dato"], "egresos_del_erp_sin_clasificar")

    def test_dpo_y_ciclo(self):
        erp = self.n["erp"]
        dpo = erp["cxp_pendiente"] / (sum(erp["compras_mes"].values()) * 1.19) * 365
        self.assertAlmostEqual(self.v["dpo"]["valor"], dpo)
        self.assertAlmostEqual(self.v["ciclo_caja"]["valor"], erp["dso"] - dpo)
        v = self.calc(erp__dso=None)
        self.assertIsNone(v["ciclo_caja"]["valor"])

    def test_crecimiento_anual_pide_24_meses(self):
        self.assertIsNone(self.v["crecimiento_anual"]["valor"])
        self.assertEqual(self.v["crecimiento_anual"]["motivo_sin_dato"], "menos_de_24_meses")
        self.assertAlmostEqual(variables.crecimiento_anual([100] * 12 + [110] * 12), 0.10)
        self.assertIsNone(variables.crecimiento_anual([100] * 23))

    def test_top5(self):
        self.assertAlmostEqual(self.v["top5_clientes"]["valor"], sum(self.n["fa"]["clientes_part"][:5]))
        v = self.calc(fa__clientes_part=[0.3, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1])
        self.assertAlmostEqual(v["top5_clientes"]["valor"], 0.8)

    def test_monto_y_carga_de_cuota(self):
        serie = self.n["fa"]["ventas_mes"]
        self.assertAlmostEqual(self.v["monto_sobre_ventas"]["valor"], 15_000_000 / sum(serie.values()))
        cuota = self.v["cuota_estimada"]["valor"]
        self.assertAlmostEqual(self.v["carga_cuota_ventas"]["valor"],
                               (cuota + 180_000) / statistics.median(serie.values()))

    def test_dscr_completo(self):
        erp = self.n["erp"]
        flujo = statistics.mean(erp["flujo_mes"].values()) + statistics.mean(erp["financieros_mes"].values())
        cuota = self.v["cuota_estimada"]["valor"]
        self.assertEqual(self.v["servicio_deuda_vigente"]["valor"], 180_000)
        self.assertEqual(self.v["servicio_deuda_vigente"]["fuente"], "DEC")
        self.assertAlmostEqual(self.v["cobertura_cuota"]["valor"], flujo / (cuota + 180_000))

    def test_dscr_sin_declarar_usa_lo_que_ve_el_erp(self):
        v = self.calc(dec__cuotas_vigentes_mes=None)
        self.assertEqual(v["servicio_deuda_vigente"]["fuente"], "ERP")
        self.assertAlmostEqual(v["servicio_deuda_vigente"]["valor"], 180_000)
        v = self.calc(dec__cuotas_vigentes_mes=None, erp__financieros_mes=None)
        self.assertIsNone(v["servicio_deuda_vigente"]["valor"])
        self.assertEqual(v["servicio_deuda_vigente"]["motivo_sin_dato"], "no_declarado_ni_detectado")

    def test_dscr_estresado(self):
        erp = self.n["erp"]
        flujo = statistics.mean(erp["flujo_mes"].values()) + statistics.mean(erp["financieros_mes"].values())
        ventas_mes = sum(erp["ventas_mes"].values()) / 12
        flujo_e = flujo - 0.20 * ventas_mes * self.v["margen_bruto"]["valor"]
        cuota_e = variables.cuota_francesa(15_000_000, 24, 0.02 + 0.02 / 12)
        self.assertGreater(cuota_e, self.v["cuota_estimada"]["valor"])
        self.assertAlmostEqual(self.v["cobertura_cuota_estresada"]["valor"], flujo_e / (cuota_e + 180_000))
        self.assertLess(self.v["cobertura_cuota_estresada"]["valor"], self.v["cobertura_cuota"]["valor"])

    def test_deuda_ebitda(self):
        ebitda = self.v["ebitda_mes"]["valor"]
        self.assertAlmostEqual(self.v["deuda_financiera_ebitda"]["valor"], 6_000_000 / (ebitda * 12))
        self.assertEqual(self.v["deuda_financiera_ebitda"]["calidad"], "declarado")
        v = self.calc(dec__deuda_financiera=None)
        self.assertEqual(v["deuda_financiera_ebitda"]["motivo_sin_dato"], "deuda_no_declarada")
        v = self.calc(erp__gastos_operativos_mes={m: 10_000_000 for m in self.n["meses"]})
        self.assertIsNone(v["deuda_financiera_ebitda"]["valor"])
        self.assertEqual(v["deuda_financiera_ebitda"]["motivo_sin_dato"], "ebitda_no_positivo")
        ind = {i["codigo"]: i for i in estandar.indicadores(v, SCORECARDS)}
        self.assertEqual(ind["deuda_financiera_ebitda"]["lectura"], "alerta")

    def test_ptvg(self):
        self.assertIsNone(self.v["ptvg"]["valor"])
        self.assertEqual(self.v["ptvg"]["motivo_sin_dato"], "sin_garantia_real")
        v = self.calc(dec__garantia_valor=30_000_000, dec__garantia_tipo="hipoteca")
        self.assertAlmostEqual(v["ptvg"]["valor"], 0.5)
        v = self.calc(dec__garantia_valor=30_000_000, dec__garantia_tipo="aval")
        self.assertEqual(v["ptvg"]["motivo_sin_dato"], "garantia_no_real")


class TestCMF(unittest.TestCase):
    cfg = SCORECARDS

    def test_tabla_literal(self):
        pi = calificacion.pi_generica
        self.assertEqual(pi("0", "sin_garantia", self.cfg), 0.0491)
        self.assertEqual(pi("1-29", "sin_garantia", self.cfg), 0.2293)
        self.assertEqual(pi("0", "ptvg_hasta_100", self.cfg), 0.0186)
        self.assertEqual(pi("0", "ptvg_sobre_100", self.cfg), 0.0268)
        self.assertEqual(pi("60-89", "ptvg_sobre_100", self.cfg), 0.4131)
        self.assertEqual(pi("incumplimiento", "sin_garantia", self.cfg), 1.0)
        self.assertEqual(self.cfg["calificacion"]["pd_ancla"], pi("0", "sin_garantia", self.cfg))

    def test_columna_y_sensibilidad(self):
        c = calificacion.cmf(0.03, None, self.cfg)
        self.assertEqual(c["columna"], "sin_garantia")
        self.assertEqual([s["pi"] for s in c["sensibilidad"]], [0.2293, 0.4530, 0.6163, 0.0186])
        c = calificacion.cmf(0.03, 0.8, self.cfg)
        self.assertEqual((c["columna"], c["pi_estandar"], len(c["sensibilidad"])), ("ptvg_hasta_100", 0.0186, 3))
        self.assertEqual(calificacion.cmf(0.03, 1.2, self.cfg)["columna"], "ptvg_sobre_100")

    def test_categoria_equivalente(self):
        cat = calificacion.categoria_equivalente
        self.assertEqual(cat(0.03, self.cfg), "A5")
        self.assertEqual(cat(0.001, self.cfg), "A2")  # PI igual a la PD cuenta
        self.assertEqual(cat(0.0001, self.cfg), "A1")
        self.assertEqual(cat(0.12, self.cfg), "B1")
        self.assertIsNone(cat(0.5, self.cfg))
        self.assertIsNone(cat(None, self.cfg))

    def test_perdida_esperada(self):
        pe = calificacion.perdida_esperada(0.04, 10_000_000, self.cfg)
        self.assertEqual(pe["lgd"], 0.45)
        self.assertAlmostEqual(pe["el_pct"], 0.018)
        self.assertEqual(pe["el_clp"], 180_000)
        self.assertIn("por verificar", pe["lgd_fuente"])
        self.assertIn("referencia", pe["nota"])
        sin = calificacion.perdida_esperada(None, 10_000_000, self.cfg)
        self.assertIsNone(sin["el_clp"])


class TestEstandar(unittest.TestCase):
    def test_lecturas(self):
        mayor = {"sentido": "mayor", "sano": 1.25, "alerta": 1.0}
        menor = {"sentido": "menor", "sano": 30, "alerta": 60}
        leer = estandar.leer
        self.assertEqual([leer(x, mayor) for x in (1.3, 1.25, 1.1, 0.9, None)],
                         ["sano", "sano", "medio", "alerta", "sin_dato"])
        self.assertEqual([leer(x, menor) for x in (20, 30, 45, 61)], ["sano", "sano", "medio", "alerta"])
        self.assertEqual(leer(1.5, {"sentido": "menor", "sano": 1.0, "alerta": None}), "medio")
        cats = {"categorias": {"sano": ["inversion"], "alerta": ["pagar_otra_deuda"]}}
        self.assertEqual([leer(x, cats) for x in ("inversion", "pagar_otra_deuda", "otro")],
                         ["sano", "alerta", "medio"])

    def test_destino_pagar_deuda_es_alerta(self):
        vs = {"destino_fondos": {"codigo": "destino_fondos", "valor": "refinanciar", "motivo_sin_dato": None}}
        ind = {i["codigo"]: i for i in estandar.indicadores(vs, SCORECARDS)}
        self.assertEqual(ind["destino_fondos"]["lectura"], "alerta")

    def test_cinco_c(self):
        inds = [{"codigo": "a", "cinco_c": "capacidad", "lectura": "sano"},
                {"codigo": "b", "cinco_c": "capacidad", "lectura": "medio"},
                {"codigo": "c", "cinco_c": "capacidad", "lectura": "sin_dato"},
                {"codigo": "d", "cinco_c": "colateral", "lectura": "sin_dato"},
                {"codigo": "e", "cinco_c": "condiciones", "lectura": "alerta"},
                {"codigo": "f", "cinco_c": "condiciones", "lectura": "sano"}]
        c = {x["c"]: x for x in estandar.cinco_c(inds, SCORECARDS)}
        self.assertEqual([x["c"] for x in estandar.cinco_c(inds, SCORECARDS)],
                         ["capacidad", "caracter", "capital", "colateral", "condiciones"])
        self.assertEqual((c["capacidad"]["lectura"], c["capacidad"]["cobertura"]), ("medio", "media"))
        self.assertEqual((c["condiciones"]["lectura"], c["condiciones"]["cobertura"]), ("alerta", "alta"))
        self.assertEqual((c["colateral"]["lectura"], c["colateral"]["cobertura"]), ("sin_dato", "baja"))
        self.assertEqual(c["capacidad"]["indicadores"], ["a", "b", "c"])

    def test_capital_baja_por_f22(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        capital = next(c for c in ev["cinco_c"] if c["c"] == "capital")
        self.assertEqual(capital["cobertura"], "baja")
        self.assertEqual(capital["falta"], "balance F22 (por mapear)")

    def test_indicadores_de_la_panaderia(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        ind = {i["codigo"]: i for i in ev["indicadores_estandar"]}
        for codigo in ("cobertura_cuota", "cobertura_cuota_estresada", "deuda_financiera_ebitda", "margen_bruto",
                       "margen_ebitda", "dso", "dpo", "ciclo_caja", "dias_de_caja", "ventas_volatilidad",
                       "crecimiento_anual", "concentracion_cliente_top1", "top5_clientes", "hhi_clientes",
                       "antiguedad_meses", "monto_sobre_ventas", "carga_cuota_ventas", "ptvg", "destino_fondos"):
            self.assertIn(codigo, ind)
            for k in ("nombre", "cinco_c", "valor", "unidad", "umbral", "lectura", "fuente"):
                self.assertIn(k, ind[codigo])
        self.assertEqual(ind["crecimiento_anual"]["lectura"], "sin_dato")
        self.assertEqual(ind["cobertura_cuota"]["lectura"], "alerta")
        self.assertEqual(ind["destino_fondos"]["lectura"], "sano")
        meses_caja = next(v for v in ev["variables"] if v["codigo"] == "meses_de_caja")["valor"]
        self.assertAlmostEqual(ind["dias_de_caja"]["valor"], meses_caja * 30.4167, places=2)


class TestSalidas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.ev = riesgo.evaluar_pyme(cls.exp)

    def test_version_y_config(self):
        self.assertEqual(riesgo.VERSION_MODELO, "0.5.0")  # el código no cambió; scorecards.json pasa a 0.5.1 (calibrado)
        self.assertEqual(self.ev["version_scorecards"], "0.5.1")
        self.assertEqual(SCORECARDS["disparadores"]["T10"]["cobertura_min"], 1.25)
        areas = SCORECARDS["areas"]
        for area, codigo in (("flujo_de_caja", "margen_ebitda"), ("uso_de_fondos_y_capacidad_de_pago", "dpo"),
                             ("uso_de_fondos_y_capacidad_de_pago", "cobertura_cuota_estresada"),
                             ("industria_y_negocio", "top5_clientes"), ("flujo_de_caja", "ventas_volatilidad")):
            self.assertIn("fuente", areas[area]["variables"][codigo], codigo)

    def test_estres(self):
        e = self.ev["estres"]
        self.assertEqual(e["supuestos"]["caida_ventas"], 0.20)
        self.assertLess(e["dscr_estresado"], e["dscr_base"])
        self.assertFalse(e["pasa"])
        sano = riesgo.evaluar.estres({"cobertura_cuota": {"valor": 2.0}, "cobertura_cuota_estresada": {"valor": 1.3}},
                                     SCORECARDS)
        self.assertTrue(sano["pasa"])
        self.assertIsNone(riesgo.evaluar.estres({}, SCORECARDS)["pasa"])

    def test_calificacion_con_cmf_y_el(self):
        c = self.ev["calificacion"]
        self.assertEqual(c["cmf"]["pi_estandar"], 0.0491)
        self.assertEqual(c["cmf"]["categoria_equivalente"], calificacion.categoria_equivalente(c["pd"], SCORECARDS))
        pe = c["perdida_esperada"]
        self.assertEqual(pe["ead"], 15_000_000)
        # 0.5.1: la PE usa la PD sin redondear (c["pd"] va a 5 decimales): hasta ±34 pesos de diferencia
        self.assertAlmostEqual(pe["el_clp"], c["pd"] * 0.45 * 15_000_000, delta=0.000005 * 0.45 * 15_000_000 + 1)

    def test_t10_con_cuotas_vigentes(self):
        t10 = next(d for d in self.ev["disparadores"] if d["id"] == "T10")
        self.assertTrue(t10["activo"])
        self.assertIn("cuotas vigentes 0,18 M", t10["valor"])

    def test_segunda_calificacion_y_ficha(self):
        r = riesgo.aplicar_respuestas(self.ev, [{"id": "T1-2026-03-06", "estado": "explicada", "resumen": ""},
                                                {"id": "T10", "estado": "explicada", "resumen": ""}],
                                      expediente=self.exp)
        self.assertIn("cmf", r["calificacion"])
        self.assertIn("perdida_esperada", r["calificacion"])
        for k in ("indicadores_estandar", "cinco_c", "estres"):
            self.assertIn(k, r)
        ficha = r["salidas"]["banco"]
        for k in ("cinco_c", "indicadores_estandar", "cmf", "perdida_esperada"):
            self.assertIn(k, ficha)
        textos = [i["texto"] for i in r["salidas"]["pyme"]["informe"] if i["tipo"] == "sensibilidad_cmf"]
        self.assertIn("con 1 día de mora tu PD estándar sube de 4,91 % a 22,93 %: pagar al día es lo que más pesa",
                      textos)
        self.assertTrue(any("baja a 1,86 %" in t for t in textos))
        self.assertNotIn("sensibilidad_cmf", [i["tipo"] for i in self.ev["informe"]])  # solo en la salida a la pyme

    def test_rechazo_tambien_trae_sensibilidad(self):
        r = riesgo.aplicar_respuestas(self.ev, [{"id": "T1-2026-03-06", "estado": "contradicha", "resumen": ""}],
                                      expediente=self.exp)
        self.assertEqual(r["estado"], "rechazado")
        self.assertTrue(any(i["tipo"] == "sensibilidad_cmf" for i in r["salidas"]["pyme"]["informe"]))

    def test_sin_calificacion_trae_las_llaves(self):
        exp = expediente_demo()
        exp["fuentes"]["KYC"]["crudo"]["kyc_ok"] = False
        ev = riesgo.evaluar_pyme(exp)
        self.assertEqual(ev["estado"], "sin_calificacion")
        self.assertIsNone(ev["calificacion"]["cmf"]["categoria_equivalente"])
        self.assertIsNone(ev["calificacion"]["perdida_esperada"]["el_clp"])
        self.assertIsNone(ev["estres"]["pasa"])
        self.assertEqual(len(ev["cinco_c"]), 5)

    def test_estandar_puro(self):
        with open(os.path.join(os.path.dirname(riesgo.__file__), "estandar.py")) as f:
            cuerpo = f.read().split('"""', 2)[-1]
        for prohibido in ("obtencion", "datetime.now", "date.today", "os.environ", "urllib"):
            self.assertNotIn(prohibido, cuerpo)


if __name__ == "__main__":
    unittest.main()
