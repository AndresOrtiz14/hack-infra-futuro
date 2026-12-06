"""Pruebas de los pasos 4 a 9 (disparadores, calificación, base de faltantes, entrevista). Desde la raíz:

    python3 -m unittest discover -s modules/riesgo/tests -v
"""
from __future__ import annotations

import copy
import json
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import calificacion, disparadores, faltantes, normalizar, variables  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
CONSENT = {"alcance": list(riesgo.FUENTES), "aceptado_en": "2026-12-05T20:00:00Z"}
FIX = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "demo", "fixtures", "pymes",
                                   "panaderia-los-aromos"))


def expediente_demo(**kw):
    return riesgo.armar_expediente(PYME, consentimiento=CONSENT, corte=date(2026, 12, 6), usar_mocks=True, **kw)


def leer(nombre):
    with open(os.path.join(FIX, nombre)) as f:
        return json.load(f)


class TestDisparadores(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.ev = riesgo.evaluar_pyme(cls.exp)
        cls.t = {d["id"]: d for d in cls.ev["disparadores"]}

    def test_trece_siempre(self):
        self.assertEqual([d["id"] for d in self.ev["disparadores"]], [f"T{i}" for i in range(1, 14)])
        for d in self.ev["disparadores"]:
            for k in ("id", "nombre", "regla", "activo", "valor", "severidad", "tipo", "area", "variable"):
                self.assertIn(k, d)

    def test_t1_se_activa_en_la_panaderia(self):
        self.assertTrue(self.t["T1"]["activo"])
        fila = next(f for f in self.ev["faltantes"] if f["disparador"] == "T1")
        self.assertEqual(fila["id"], "T1-2026-03-06")
        self.assertEqual(fila["evidencia"]["referencia"], "2026-03 a 2026-06")
        self.assertEqual(fila["impacto_puntos"], -SCORECARDS["castigos"]["alta"])

    def test_panaderia_activos(self):
        self.assertEqual(sorted(d["id"] for d in self.ev["disparadores"] if d["activo"]), ["T1", "T10"])
        self.assertTrue(self.ev["requiere_entrevista"])

    def test_variable_none_no_activa(self):
        n = normalizar.normalizar(self.exp)
        vs = {v["codigo"]: v for v in variables.calcular(n)}
        for codigo in ("x_payku_vs_sii", "x_payku_vs_sii_max_mes", "cobertura_cuota", "concentracion_cliente_top1"):
            vs[codigo] = dict(vs[codigo], valor=None)
        t = {d["id"]: d for d in disparadores.evaluar(n, vs, n["estados"], SCORECARDS)}
        self.assertFalse(t["T1"]["activo"])
        self.assertFalse(t["T10"]["activo"])  # None < 1,2 sería verdadero si se tratara como 0
        self.assertFalse(t["T9"]["activo"])

    def test_sancion_va_al_informe_no_a_la_base(self):
        self.assertEqual([i["tipo"] for i in self.ev["informe"]], ["sancion"])
        self.assertFalse(any(f["area"] == "identidad_y_socios" for f in self.ev["faltantes"]))

    def test_evidencia_sin_terceros(self):
        texto = str(self.ev["faltantes"]) + str(self.ev["disparadores"]) + str(self.ev["informe"])
        for prohibido in ("CAFE CENTRAL", "76900100", "INVERSIONES DEL SUR"):
            self.assertNotIn(prohibido, texto)

    def test_t12_fuente_no_conectada(self):
        exp = expediente_demo()
        exp["fuentes"]["ERP"] = {"estado": riesgo.VACIA, "motivo": "erp_no_conectado", "partes": {}, "crudo": {}}
        ev = riesgo.evaluar_pyme(exp)
        fila = next(f for f in ev["faltantes"] if f["id"] == "T12-ERP")
        self.assertEqual(fila["tipo"], "dato_faltante")
        # 0.5.2: una fuente esperada sin conectar castiga `fuente_faltante` a su área (esconderla no conviene)
        self.assertEqual(fila["impacto_puntos"], -15.0)

    def test_t11_sin_monto(self):
        ev = riesgo.evaluar_pyme(expediente_demo(declarado={"rubro": "panaderia"}))
        fila = next(f for f in ev["faltantes"] if f["id"] == "T11")
        self.assertEqual(fila["severidad"], "siempre")
        self.assertFalse(next(d for d in ev["disparadores"] if d["id"] == "T10")["activo"])  # sin cuota no hay T10


class TestPrioridad(unittest.TestCase):
    def test_formula(self):
        f = {"severidad": "alta", "impacto_puntos": -10}
        self.assertAlmostEqual(faltantes.prioridad(f, 0.8), 3 * 10 * 0.2)
        self.assertAlmostEqual(faltantes.prioridad({"severidad": "media", "impacto_puntos": None}, 0.5), 1.0)
        self.assertAlmostEqual(faltantes.prioridad({"severidad": "siempre", "impacto_puntos": None}, 0.0), 3.0)

    def test_orden_descendente(self):
        filas = [faltantes.fila("b", area="x", tipo="duda", disparador="T2", variable=None, severidad="baja",
                                pregunta_objetivo="", impacto_puntos=-2),
                 faltantes.fila("a", area="y", tipo="duda", disparador="T1", variable=None, severidad="alta",
                                pregunta_objetivo="", impacto_puntos=-10)]
        areas = [{"area": "x", "confianza": 0.5}, {"area": "y", "confianza": 0.5}]
        out = faltantes.ordenar(filas, areas)
        self.assertEqual([f["id"] for f in out], ["a", "b"])
        self.assertEqual([f["prioridad"] for f in out], [15.0, 1.0])

    def test_panaderia_ordenada(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        p = [f["prioridad"] for f in ev["faltantes"]]
        self.assertEqual(p, sorted(p, reverse=True))


class TestCalificacion(unittest.TestCase):
    cfg = SCORECARDS["calificacion"]

    def test_pd_ancla_en_centro_medio(self):
        centro = calificacion.centro_medio(self.cfg)
        self.assertEqual(centro, 62.5)
        self.assertAlmostEqual(calificacion.pd(centro, self.cfg), 0.0491, places=10)

    def test_pd_monotona(self):
        pds = [calificacion.pd(g, self.cfg) for g in range(0, 101, 5)]
        self.assertTrue(all(a > b for a, b in zip(pds, pds[1:])))

    def test_tramos(self):
        self.assertEqual(calificacion.tramo(75, self.cfg), "bajo")
        self.assertEqual(calificacion.tramo(50, self.cfg), "medio")
        self.assertEqual(calificacion.tramo(49.9, self.cfg), "alto")

    def test_global_ponderado_por_confianza(self):
        areas = [{"area": "a", "peso_global": 1, "puntaje_ajustado": 100, "confianza": 1.0},
                 {"area": "b", "peso_global": 1, "puntaje_ajustado": 0, "confianza": 0.25},
                 {"area": "c", "peso_global": 1, "puntaje_ajustado": None, "confianza": 0.0}]
        c = calificacion.primera(areas, [], True, self.cfg)
        # c no tiene dato: no cuenta como 0 (lo que falta por la pyme lo cobra el piso de 0.5.0, no esta cuenta)
        self.assertEqual(c["global"], round((100 * 1 + 0 * 0.25) / (1 + 0.25), 1))
        self.assertEqual(c["semaforo"], "verde")

    def test_semaforo_rojo_con_compuerta_caida(self):
        exp = expediente_demo()
        exp["fuentes"]["KYC"]["crudo"]["kyc_ok"] = False
        ev = riesgo.evaluar_pyme(exp)
        self.assertEqual(ev["estado"], "sin_calificacion")
        self.assertEqual(ev["calificacion"]["semaforo"], "rojo")
        self.assertIsNone(ev["calificacion"]["global"])

    def test_panaderia_no_cubre_la_cuota_queda_en_rojo(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        c = ev["calificacion"]
        self.assertEqual([t["id"] for t in c["topes"]], ["no_cubre_cuota"])
        # 0.5.3: el tope es 49,9 × DSCR (piso 0,4), para conservar el orden por capacidad de pago bajo el tope
        dscr = next(v for v in ev["variables"] if v["codigo"] == "cobertura_cuota")["valor"]
        self.assertEqual(c["global"], round(49.9 * max(0.4, min(1.0, dscr)), 1))
        self.assertLess(c["global"], 49.9)
        self.assertGreater(c["global_sin_tope"], 50)  # sin el tope quedaría en tramo medio
        self.assertEqual((c["tramo"], c["semaforo"]), ("alto", "rojo"))
        area = next(a for a in ev["areas"] if a["area"] == "flujo_de_caja")
        self.assertEqual(area["puntaje_ajustado"], round(area["puntaje"] - 20, 1))  # 0.5.1: castigo alta 20 (antes 10)


class TestEntrevista(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.ev = riesgo.evaluar_pyme(cls.exp)

    def test_ids_de_los_fixtures_existen(self):
        ids = {f["id"] for f in self.ev["faltantes"]}
        for nombre in ("respuestas-buenas.json", "respuestas-malas.json"):
            for r in leer(nombre):
                self.assertIn(r["id"], ids, nombre)

    def test_rechazo_con_t1_contradicha(self):
        r = riesgo.aplicar_respuestas(self.ev, leer("respuestas-malas.json"), expediente=self.exp)
        self.assertEqual(r["estado"], "rechazado")
        self.assertIsNone(r["salidas"]["banco"])
        t1 = [j for j in r["justificacion"] if j["fila_id"].startswith("T1-")]
        self.assertEqual(len(t1), 1)
        self.assertTrue(t1[0]["condicion"].startswith("3."))
        for k in ("condicion", "fila_id", "area", "variable", "evidencia", "que_aportar"):
            self.assertIn(k, t1[0])
        self.assertEqual(r["salidas"]["pyme"]["justificacion"], r["justificacion"])
        self.assertFalse(r["filtro"]["pasa"])

    def test_segunda_calificacion_sube_con_explicaciones(self):
        r = riesgo.aplicar_respuestas(self.ev, leer("respuestas-buenas.json"), expediente=self.exp)
        self.assertEqual(r["estado"], "segunda_calificacion")
        # explicar sube el global sin tope, pero no quita el tope de capacidad de pago (explica, no borra)
        self.assertGreater(r["calificacion"]["global_sin_tope"], self.ev["calificacion"]["global_sin_tope"])
        self.assertEqual(r["calificacion"]["global"], self.ev["calificacion"]["global"])
        self.assertEqual(r["calificacion"]["semaforo"], "rojo")
        t1 = next(f for f in r["faltantes"] if f["disparador"] == "T1")
        self.assertEqual(t1["impacto_puntos"], -10.0)  # recupera el 50 % de 20 (0.5.1; antes 10) y la alerta sigue visible
        self.assertEqual(t1["estado"], "explicada")
        self.assertTrue(r["filtro"]["pasa"])
        self.assertIsNotNone(r["salidas"]["banco"])
        self.assertLessEqual(len(r["salidas"]["pyme"]["que_pulir"]), 5)
        self.assertEqual(self.ev["faltantes"][0]["estado"], "abierta")  # la evaluación original no cambia

    def test_contradicha_sube_el_castigo(self):
        ev = riesgo.evaluar_pyme(expediente_demo())
        for f in ev["faltantes"]:  # T1 como media para que la contradicción no rechace
            f["severidad"] = "media"
        r = riesgo.aplicar_respuestas(ev, [{"id": "T1-2026-03-06", "estado": "contradicha", "resumen": ""}])
        self.assertEqual(r["estado"], "segunda_calificacion")
        t1 = next(f for f in r["faltantes"] if f["disparador"] == "T1")
        self.assertEqual(t1["impacto_puntos"], -9.6)  # 0.5.1: media 6,4 (antes 5) × 1,5

    def test_dato_aportado_recalcula(self):
        exp = expediente_demo(declarado={"rubro": "panaderia"})
        ev = riesgo.evaluar_pyme(exp)
        resp = [{"id": "T1-2026-03-06", "estado": "explicada", "resumen": ""},
                {"id": "T11", "estado": "dato_aportado", "resumen": "",
                 "datos": {"monto_solicitado": 3_000_000, "plazo_meses": 36, "destino_fondos": "capital_de_trabajo"}}]
        r = riesgo.aplicar_respuestas(ev, resp, expediente=exp)
        self.assertTrue(r["recalculada"])
        self.assertEqual(r["estado"], "segunda_calificacion")
        self.assertEqual(next(f for f in r["faltantes"] if f["id"] == "T11")["estado"], "dato_aportado")
        self.assertIsNone(exp["fuentes"]["DEC"]["crudo"].get("monto_solicitado"))  # no muta el expediente

    def test_dato_aportado_que_abre_otra_duda_rechaza(self):
        exp = expediente_demo(declarado={"rubro": "panaderia"})
        ev = riesgo.evaluar_pyme(exp)
        resp = [{"id": "T1-2026-03-06", "estado": "explicada", "resumen": ""},
                {"id": "T11", "estado": "dato_aportado", "resumen": "",
                 "datos": {"monto_solicitado": 15_000_000, "plazo_meses": 24, "destino_fondos": "inversion"}}]
        r = riesgo.aplicar_respuestas(ev, resp, expediente=exp)
        self.assertEqual(r["estado"], "rechazado")
        self.assertIn("T10", [j["fila_id"] for j in r["justificacion"]])

    def test_t11_sin_aportar_rechaza(self):
        ev = riesgo.evaluar_pyme(expediente_demo(declarado={"rubro": "panaderia"}))
        r = riesgo.aplicar_respuestas(ev, [{"id": "T1-2026-03-06", "estado": "explicada", "resumen": ""}])
        self.assertTrue(any(j["condicion"].startswith("2.") and j["fila_id"] == "T11" for j in r["justificacion"]))

    def test_estado_invalido(self):
        with self.assertRaises(ValueError):
            riesgo.aplicar_respuestas(self.ev, [{"id": "T10", "estado": "quizas"}])


class TestFiltro(unittest.TestCase):
    def setUp(self):
        self.ev2 = {"compuertas": {"G1": {"pasa": True}, "G2": {"pasa": True}, "G3": {"pasa": True}},
                    "fuentes": {f: {"estado": "conectada"} for f in riesgo.FUENTES},
                    "faltantes": [{"id": "T1", "severidad": "alta", "estado": "explicada"},
                                  {"id": "T7", "severidad": "media", "estado": "sin_respuesta"}]}

    def test_pasa_verificada_y_completa(self):
        self.assertTrue(riesgo.entrevista.filtro(self.ev2)["pasa"])

    def test_no_pasa_con_alta_abierta(self):
        ev2 = copy.deepcopy(self.ev2)
        ev2["faltantes"][0]["estado"] = "sin_respuesta"
        self.assertFalse(riesgo.entrevista.filtro(ev2)["pasa"])

    def test_no_pasa_sin_fapro(self):
        ev2 = copy.deepcopy(self.ev2)
        ev2["fuentes"]["FA"]["estado"] = "vacia"
        f = riesgo.entrevista.filtro(ev2)
        self.assertFalse(f["pasa"])
        self.assertTrue(any("FA" in m for m in f["motivos"]))

    def test_capas_nuevas_puras(self):
        base = os.path.dirname(riesgo.__file__)
        for archivo in ("disparadores.py", "calificacion.py", "entrevista.py", "faltantes.py"):
            with open(os.path.join(base, archivo)) as f:
                cuerpo = f.read().split('"""', 2)[-1]
            for prohibido in ("obtencion", "datetime.now", "date.today", "os.environ", "urllib"):
                self.assertNotIn(prohibido, cuerpo, archivo)


if __name__ == "__main__":
    unittest.main()
