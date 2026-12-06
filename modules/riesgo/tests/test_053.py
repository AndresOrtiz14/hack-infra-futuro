"""0.5.3: correcciones que salieron del estrés de V6 con 500 datasets (modules/riesgo/estres/).

Datos malos que botaban el modelo o lo distorsionaban sin aviso, la entrevista y la capacidad de pago.
"""
from __future__ import annotations

import copy
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import calificacion, normalizar  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402
from riesgo.tests.test_paso4 import expediente_demo  # noqa: E402


def por_codigo(ev):
    return {v["codigo"]: v for v in ev["variables"]}


class TestConversiones(unittest.TestCase):
    def test_a_clp_infinito_y_bool(self):
        self.assertIsNone(normalizar.a_clp("inf"))
        self.assertIsNone(normalizar.a_clp(float("inf")))
        self.assertIsNone(normalizar.a_clp(float("nan")))
        self.assertIsNone(normalizar.a_clp(True))
        self.assertEqual(normalizar.a_clp("71225368"), 71225368)

    def test_a_meses(self):
        self.assertEqual(normalizar.a_meses("24 meses"), 24)
        self.assertEqual(normalizar.a_meses(36.0), 36)
        for malo in (0, -3, 600, "dos años", None, True, 12.5):
            self.assertIsNone(normalizar.a_meses(malo), malo)

    def test_si_no(self):
        self.assertTrue(normalizar.si_no("true"))
        self.assertTrue(normalizar.si_no(True))
        self.assertFalse(normalizar.si_no("false"))
        self.assertFalse(normalizar.si_no(None))

    def test_compra_a_credito_es_compra(self):
        self.assertEqual(normalizar.clase_egreso("compra a credito proveedor"), "compra")
        self.assertEqual(normalizar.clase_egreso("cuota credito banco"), "financiero")


class TestDatosMalos(unittest.TestCase):
    def test_plazo_como_texto_no_bota(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        exp = expediente_demo()
        exp["fuentes"]["DEC"]["crudo"]["plazo_meses"] = f"{exp['fuentes']['DEC']['crudo']['plazo_meses']} meses"
        ev2 = riesgo.evaluar_pyme(exp)
        self.assertEqual(ev2["calificacion"]["global"], ev["calificacion"]["global"])

    def test_tgr_false_como_texto_no_borra_la_deuda(self):
        exp = expediente_demo()
        crudo = exp["fuentes"]["FA"]["crudo"]
        deudas = ((crudo.get("tgr_deuda") or {}).get("data") or {}).get("tgr_certificate_debt_agreements")
        if not deudas:
            self.skipTest("la panadería no trae deuda TGR")
        n = normalizar.normalizar(exp)["fa"]["deuda_tgr_sin_convenio"]
        for d in deudas:
            d["has_tgr_agreement"] = "false" if not d.get("has_tgr_agreement") else d["has_tgr_agreement"]
        self.assertEqual(normalizar.normalizar(exp)["fa"]["deuda_tgr_sin_convenio"], n)

    def test_nullify_texto_no_bota(self):
        exp = expediente_demo()
        for t in exp["fuentes"]["PK"]["crudo"].get("transacciones") or []:
            t["nullify"] = "no"
        riesgo.evaluar_pyme(exp)

    def test_fa_partes_vacias_se_deducen_del_crudo(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        exp = expediente_demo()
        exp["fuentes"]["FA"]["partes"] = {}
        ev2 = riesgo.evaluar_pyme(exp)
        self.assertEqual({k: g["pasa"] for k, g in ev2["compuertas"].items()},
                         {k: g["pasa"] for k, g in ev["compuertas"].items()})


class TestEntrevista(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.ev = riesgo.evaluar_pyme(cls.exp)
        cls.fila = cls.ev["faltantes"][0]["id"]

    def test_id_repetido_vale_el_primero(self):
        r = riesgo.aplicar_respuestas(self.ev, [{"id": self.fila, "estado": "contradicha", "resumen": "a"},
                                                {"id": self.fila, "estado": "explicada", "resumen": "b"}])
        f = next(x for x in r["faltantes"] if x["id"] == self.fila)
        self.assertEqual(f["estado"], "contradicha")
        self.assertTrue(any("repetida" in a for a in r["avisos"]))

    def test_id_desconocido_no_aporta_datos(self):
        r = riesgo.aplicar_respuestas(self.ev, [{"id": "NO-EXISTE", "estado": "dato_aportado", "resumen": "",
                                                 "datos": {"monto_solicitado": 1000000}}], expediente=self.exp)
        self.assertFalse(r["recalculada"])

    def test_plazo_absurdo_no_levanta_el_tope(self):
        r = riesgo.aplicar_respuestas(self.ev, [{"id": self.fila, "estado": "dato_aportado", "resumen": "",
                                                 "datos": {"plazo_meses": 600}}], expediente=self.exp)
        self.assertFalse(r["recalculada"])
        self.assertTrue(any("plazo_meses" in a for a in r["avisos"]))

    def test_dato_aportado_sin_datos_cuenta_como_explicada(self):
        r = riesgo.aplicar_respuestas(self.ev, [{"id": self.fila, "estado": "dato_aportado", "resumen": "x"}])
        f = next(x for x in r["faltantes"] if x["id"] == self.fila)
        self.assertEqual(f["estado"], "explicada")


class TestCapacidad(unittest.TestCase):
    def test_tope_proporcional_conserva_el_orden(self):
        cfg = copy.deepcopy(SCORECARDS)
        vs = lambda d: {"cobertura_cuota": {"valor": d, "distribucion": None}, "flujo_neto_mes": {"valor": 1}}  # noqa: E731
        a = calificacion.topes(vs(0.9), [], cfg)[0]["global_max"]
        b = calificacion.topes(vs(0.6), [], cfg)[0]["global_max"]
        c = calificacion.topes(vs(0.1), [], cfg)[0]["global_max"]
        self.assertGreater(a, b)
        self.assertGreater(b, c)
        self.assertEqual(c, round(49.9 * 0.4, 1))

    def test_caja_con_holgura_quita_el_tope(self):
        cfg = copy.deepcopy(SCORECARDS)
        v = {"cobertura_cuota": {"valor": 0.9, "distribucion": None, "caja_holgura_meses": 5},
             "flujo_neto_mes": {"valor": 1000}}
        self.assertEqual(calificacion.topes(v, [], cfg), [])
        v["cobertura_cuota"]["caja_holgura_meses"] = 1
        self.assertEqual([t["id"] for t in calificacion.topes(v, [], cfg)], ["no_cubre_cuota"])

    def test_servicio_de_deuda_es_el_mayor(self):
        exp = expediente_demo()
        exp["fuentes"]["DEC"]["crudo"]["cuotas_vigentes_mes"] = 0  # declara 0 con un leasing visible en el ERP
        vs = por_codigo(riesgo.evaluar_pyme(exp))
        self.assertGreater(vs["servicio_deuda_vigente"]["valor"], 0)


if __name__ == "__main__":
    unittest.main()
