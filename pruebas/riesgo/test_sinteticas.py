"""Pruebas a ciegas del modelo de riesgo de Marco con el dataset sintético (solo biblioteca estándar).

    python3 pruebas/riesgo/generar_sinteticas.py      # una vez, o si cambia el generador
    python3 -m unittest discover -s pruebas/riesgo -v

Llama solo a la API pública de modules/riesgo (armar_expediente, evaluar_pyme, aplicar_respuestas), con
fixtures=pruebas/riesgo/pymes, igual que la llamaría Danilo. No mira archivos internos del módulo.

- TestContrato: formas e invariantes de CLAUDE.md del módulo. Deben pasar siempre.
- TestPerfiles: cada perfil sintético dispara la regla para la que se construyó.
- TestCriterio: lo que un analista esperaría y el modelo 0.4.0 todavía no hace. Marcadas como
  expectedFailure: si Marco lo cambia, unittest avisa ("unexpected success") y se quita la marca.
"""
from __future__ import annotations

import copy
import json
import os
import sys
import unittest
from datetime import date

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", ".."))
sys.path.insert(0, os.path.join(RAIZ, "modules"))
sys.path.insert(0, AQUI)

import riesgo  # noqa: E402
import generar_sinteticas as gen  # noqa: E402

PYMES = os.path.join(AQUI, "pymes")
CORTE = date(2026, 12, 6)
CONSENT = {"alcance": list(riesgo.FUENTES), "aceptado_en": "2026-12-05T20:00:00Z"}
_cache = {}


def setUpModule():
    if not all(os.path.isdir(os.path.join(PYMES, s)) for s in gen.PERFILES):
        for i, (slug, ajustes) in enumerate(gen.PERFILES.items(), start=1):
            gen.generar(slug, ajustes, i)


def evaluar(slug):
    if slug not in _cache:
        with open(os.path.join(PYMES, slug, "pyme.json"), encoding="utf-8") as f:
            pyme = json.load(f)
        exp = riesgo.armar_expediente(pyme, consentimiento=CONSENT, corte=CORTE, usar_mocks=True, fixtures=PYMES)
        _cache[slug] = (exp, riesgo.evaluar_pyme(exp))
    return _cache[slug]


def activos(ev):
    return {d["id"] for d in ev["disparadores"] if d["activo"]}


def var(ev, codigo):
    return next(v for v in ev["variables"] if v["codigo"] == codigo)


def calificables():
    return [s for s in gen.PERFILES if evaluar(s)[1]["estado"] == "calificable"]


class TestContrato(unittest.TestCase):
    CLAVES = {"version_modelo", "version_scorecards", "expediente_id", "corte", "estado", "compuertas", "fuentes",
              "variables", "areas", "disparadores", "calificacion", "informe", "faltantes", "requiere_entrevista",
              "indicadores_estandar", "cinco_c", "estres"}

    def test_forma_de_la_evaluacion(self):
        for slug in gen.PERFILES:
            with self.subTest(slug=slug):
                ev = evaluar(slug)[1]
                self.assertEqual(self.CLAVES - set(ev), set())
                self.assertIn(ev["estado"], ("calificable", "sin_calificacion"))
                # siempre los 13, salvo con una compuerta caída: disparadores = []
                esperados = sorted(f"T{i}" for i in range(1, 14)) if ev["estado"] == "calificable" else []
                self.assertEqual(sorted(d["id"] for d in ev["disparadores"]), esperados)
                self.assertIn(ev["calificacion"]["semaforo"], ("verde", "amarillo", "rojo"))
                self.assertEqual([c["c"] for c in ev["cinco_c"]],
                                 ["capacidad", "caracter", "capital", "colateral", "condiciones"])

    def test_faltantes_ordenados_por_prioridad(self):
        for slug in gen.PERFILES:
            with self.subTest(slug=slug):
                pr = [f["prioridad"] for f in evaluar(slug)[1]["faltantes"]]
                self.assertEqual(pr, sorted(pr, reverse=True))

    def test_puntajes_en_rango(self):
        for slug in calificables():
            with self.subTest(slug=slug):
                cal = evaluar(slug)[1]["calificacion"]
                self.assertTrue(0 <= cal["global"] <= 100)
                self.assertTrue(0 < cal["pd"] < 1)
                self.assertIn(cal["tramo"], ("bajo", "medio", "alto"))

    def test_pd_baja_cuando_sube_el_global(self):
        pares = sorted((evaluar(s)[1]["calificacion"]["global"], evaluar(s)[1]["calificacion"]["pd"])
                       for s in calificables())
        pds = [pd for _, pd in pares]
        self.assertEqual(pds, sorted(pds, reverse=True), pares)

    def test_compuerta_caida_da_rojo_sin_global_ni_disparadores(self):
        for slug in ("sin-kyc", "historia-4-meses"):
            with self.subTest(slug=slug):
                ev = evaluar(slug)[1]
                self.assertEqual(ev["estado"], "sin_calificacion")
                self.assertEqual(ev["calificacion"]["semaforo"], "rojo")
                self.assertIsNone(ev["calificacion"]["global"])
                self.assertEqual(activos(ev), set())

    def test_determinista(self):
        exp, ev = evaluar("sobreendeudada")
        self.assertEqual(riesgo.evaluar_pyme(copy.deepcopy(exp)), ev)

    def test_no_modifica_el_expediente(self):
        exp, _ = evaluar("subdeclara-sii")
        antes = copy.deepcopy(exp)
        riesgo.evaluar_pyme(exp)
        self.assertEqual(exp, antes)

    def test_consentimiento(self):
        with open(os.path.join(PYMES, "sana-estable", "pyme.json"), encoding="utf-8") as f:
            pyme = json.load(f)
        armar = lambda c: riesgo.armar_expediente(pyme, consentimiento=c, corte=CORTE, usar_mocks=True,
                                                  fixtures=PYMES)
        for malo in (None, {"aceptado_en": "x"}, {"alcance": ["XX"], "aceptado_en": "x"}):
            with self.subTest(consentimiento=malo), self.assertRaises(riesgo.SinConsentimiento):
                armar(malo)
        vacio = armar({"alcance": [], "aceptado_en": "x"})  # alcance vacío: no consulta nada
        self.assertFalse([f for f, r in vacio["fuentes"].items() if r["estado"] == riesgo.CONECTADA])

    def test_entrevista_contradicha_rechaza_y_no_va_al_banco(self):
        exp, ev = evaluar("subdeclara-sii")
        t1 = [f["id"] for f in ev["faltantes"] if f["disparador"] == "T1"]
        self.assertTrue(t1)
        r = riesgo.aplicar_respuestas(ev, [{"id": i, "estado": "contradicha", "resumen": "no cuadra"} for i in t1],
                                      expediente=exp)
        self.assertEqual(r["estado"], "rechazado")
        self.assertIsNone(r["salidas"]["banco"])
        self.assertTrue(r["justificacion"])

    def test_entrevista_explicada_da_segunda_calificacion_y_ficha(self):
        exp, ev = evaluar("subdeclara-sii")
        resp = [{"id": f["id"], "estado": "explicada", "resumen": "ok"} for f in ev["faltantes"]]
        r = riesgo.aplicar_respuestas(ev, resp, expediente=exp)
        self.assertEqual(r["estado"], "segunda_calificacion")
        self.assertIsNotNone(r["salidas"]["banco"])
        self.assertEqual(r["salidas"]["banco"]["expediente_id"], ev["expediente_id"])

    def test_estado_de_respuesta_invalido(self):
        exp, ev = evaluar("subdeclara-sii")
        with self.assertRaises(ValueError):
            riesgo.aplicar_respuestas(ev, [{"id": ev["faltantes"][0]["id"], "estado": "quizas"}], expediente=exp)


class TestPerfiles(unittest.TestCase):
    ESPERADO = {  # perfil: disparadores que deben estar activos
        "subdeclara-sii": {"T1", "T2"},
        "sobreendeudada": {"T10"},
        "margen-negativo": {"T10"},
        "en-caida": {"T4", "T7"},
        "banderas-varias": {"T3", "T6", "T8", "T9"},
        "sin-formulario": {"T11"},
    }

    def test_cada_perfil_dispara_su_regla(self):
        for slug, esperado in self.ESPERADO.items():
            with self.subTest(slug=slug):
                self.assertLessEqual(esperado, activos(evaluar(slug)[1]))

    def test_control_sano_en_verde_sin_dudas(self):
        for slug in ("sana-estable", "sana-grande"):
            with self.subTest(slug=slug):
                ev = evaluar(slug)[1]
                self.assertEqual(ev["calificacion"]["semaforo"], "verde")
                self.assertEqual(ev["calificacion"]["tramo"], "bajo")
                self.assertEqual(activos(ev), set())
                self.assertTrue(ev["estres"]["pasa"])

    def test_la_sana_le_gana_a_cada_perfil_con_problemas(self):
        sana = evaluar("sana-estable")[1]["calificacion"]["global"]
        for slug in calificables():
            if slug.startswith("sana") or slug == "historia-6-meses":
                continue
            with self.subTest(slug=slug):
                self.assertLess(evaluar(slug)[1]["calificacion"]["global"], sana)

    def test_sancion_del_socio_va_al_informe_y_no_es_pregunta(self):
        ev = evaluar("socio-sancionado")[1]
        sanciones = [i for i in ev["informe"] if i.get("tipo") == "sancion"]
        self.assertTrue(sanciones)
        self.assertTrue(all(i["accionable"] is False for i in sanciones))

    def test_historia_de_6_meses_pasa_g3_y_sin_montecarlo(self):
        ev = evaluar("historia-6-meses")[1]
        self.assertEqual(ev["estado"], "calificable")
        cc = var(ev, "cobertura_cuota")
        self.assertIsNone(cc.get("distribucion"))
        self.assertIn("menos_de_12_meses", cc.get("motivo_sin_distribucion") or "")

    def test_sin_formulario_no_calcula_dscr(self):
        ev = evaluar("sin-formulario")[1]
        self.assertIsNone(var(ev, "cobertura_cuota")["valor"])


class TestCriterio(unittest.TestCase):
    """Lo que esperaría un analista de crédito. Hallazgos para Marco, no errores de código."""

    @unittest.expectedFailure
    def test_no_cubre_la_cuota_no_puede_quedar_en_tramo_medio(self):
        # sobreendeudada: DSCR ~0,39 (el flujo paga 39 % de las cuotas). Hoy: global ~74, tramo medio, amarillo.
        cal = evaluar("sobreendeudada")[1]["calificacion"]
        self.assertEqual(cal["semaforo"], "rojo")

    @unittest.expectedFailure
    def test_margen_negativo_no_puede_quedar_en_tramo_medio(self):
        # margen-negativo: compra 85 % y cuesta 95 % de lo que vende, DSCR negativo. Hoy: global ~72, amarillo.
        cal = evaluar("margen-negativo")[1]["calificacion"]
        self.assertEqual(cal["semaforo"], "rojo")

    @unittest.expectedFailure
    def test_ventas_cayendo_a_la_mitad_no_es_tramo_bajo(self):
        # en-caida: tendencia -35 % anual y último trimestre al 55 %, T4 y T7 activos. Hoy: tramo bajo.
        self.assertNotEqual(evaluar("en-caida")[1]["calificacion"]["tramo"], "bajo")


if __name__ == "__main__":
    unittest.main()
