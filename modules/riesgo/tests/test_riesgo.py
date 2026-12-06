"""Pruebas de riesgo (solo biblioteca estándar). Correr desde la raíz del repo:

    python3 -m unittest discover -s modules/riesgo/tests -v
"""
from __future__ import annotations


import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import normalizar, scorecard  # noqa: E402
from riesgo.obtencion import croma, fapro, payku, personas_para_croma  # noqa: E402
from riesgo.obtencion.fuente import CONECTADA, FALLIDA, VACIA  # noqa: E402
from riesgo.obtencion.http import ErrorFuente, enmascarar  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
CONSENT = {"alcance": ["DEC", "KYC", "ERP", "PK", "FA", "CR"], "aceptado_en": "2026-12-05T20:00:00Z"}


def expediente_demo():
    return riesgo.armar_expediente(PYME, consentimiento=CONSENT, corte=date(2026, 12, 6), usar_mocks=True)


class HTTPFalso:
    """Responde según una función (metodo, url, query, cuerpo) y guarda las llamadas."""

    def __init__(self, responder):
        self.responder, self.llamadas, self.trace = responder, [], []

    def pedir(self, metodo, url, *, headers=None, query=None, cuerpo=None, fuente=""):
        self.llamadas.append((metodo, url, query, cuerpo))
        r = self.responder(metodo, url, query or {}, cuerpo or {})
        if isinstance(r, Exception):
            raise r
        return r


class TestConversiones(unittest.TestCase):
    def test_montos(self):
        self.assertEqual(normalizar.a_clp("71225368"), 71225368)
        self.assertEqual(normalizar.a_clp("$71.225.368"), 71225368)
        self.assertEqual(normalizar.a_clp(98745), 98745)
        self.assertIsNone(normalizar.a_clp(""))
        self.assertIsNone(normalizar.a_clp("n/a"))

    def test_porcentajes_fapro(self):
        self.assertAlmostEqual(normalizar.pct_texto_a_fraccion("12.000"), 0.12)
        self.assertAlmostEqual(normalizar.pct_texto_a_fraccion("100.000"), 1.0)

    def test_meses(self):
        self.assertEqual(normalizar.mes_de("202603"), "2026-03")
        self.assertEqual(normalizar.mes_de("2026-03-17 14:10:03"), "2026-03")
        self.assertEqual(normalizar.mes_de("17/03/2026"), "2026-03")
        self.assertEqual(normalizar.meses_del_periodo("2026-02", 3), ["2025-12", "2026-01", "2026-02"])

    def test_enmascarar(self):
        t = enmascarar("rut=11111111-1&x=12.345.678-K a@b.cl")
        self.assertNotIn("11111111", t)
        self.assertNotIn("12.345", t)
        self.assertNotIn("a@b.cl", t)


class TestPanaderia(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente_demo()
        cls.ev = riesgo.evaluar_pyme(cls.exp)
        cls.v = {x["codigo"]: x for x in cls.ev["variables"]}

    def test_expediente_mock(self):
        self.assertTrue(all(f["mock"] for f in self.exp["fuentes"].values()))
        self.assertEqual(self.exp["periodo"], {"desde": "2025-11-01", "hasta": "2026-11-30"})

    def test_calificable(self):
        self.assertEqual(self.ev["estado"], "calificable")
        self.assertTrue(all(g["pasa"] for g in self.ev["compuertas"].values()))

    def test_t1_visible(self):
        # el cobro por Payku supera lo declarado en algún mes en más de 25 %
        self.assertGreater(self.v["x_payku_vs_sii_max_mes"]["valor"], 1.25)

    def test_sancion_y_beneficiario_final(self):
        self.assertEqual(self.v["sanciones_socios"]["valor"], 1)
        self.assertAlmostEqual(self.v["pct_capital_validado"]["valor"], 0.88)
        self.assertEqual(self.v["socios_persona_juridica"]["valor"], 1)

    def test_compras_no_registradas(self):
        self.assertGreater(self.v["x_compras_sii_vs_erp"]["valor"], 0)

    def test_cinco_areas_con_confianza(self):
        self.assertEqual(len(self.ev["areas"]), 5)
        for a in self.ev["areas"]:
            self.assertIsNotNone(a["puntaje"])
            self.assertTrue(0 <= a["puntaje"] <= 100)
            self.assertTrue(0 < a["confianza"] <= 1)

    def test_f29_sin_dato_no_es_cero(self):
        area = next(a for a in self.ev["areas"] if a["area"] == "uso_de_fondos_y_capacidad_de_pago")
        self.assertIn("f29_al_dia", [f["codigo"] for f in area["variables_sin_dato"]])
        self.assertLess(area["cobertura"], 1)

    def test_sin_datos_de_terceros_en_variables(self):
        texto = str(self.ev["variables"])
        self.assertNotIn("CAFE CENTRAL", texto)
        self.assertNotIn("76900100", texto)


class TestCompuertas(unittest.TestCase):
    def setUp(self):
        self.exp = expediente_demo()

    def _socios_vacios(self, auth):
        fa = self.exp["fuentes"]["FA"]
        fa["crudo"]["socios"] = {"status": "success", "code": 1, "data": {"Socios": []}}
        fa["partes"]["socios"] = VACIA
        fa["crudo"]["perfil"]["data"]["company"]["authentication"] = auth
        return riesgo.evaluar_pyme(self.exp)

    def test_socios_vacios_con_certificado_no_es_sin_socios(self):
        ev = self._socios_vacios("certificate")
        self.assertEqual(ev["estado"], "sin_calificacion")
        self.assertEqual(ev["compuertas"]["G2"]["motivo"], "vinculada_con_certificado")
        self.assertIn("G2-socios", [f["id"] for f in ev["faltantes"]])

    def test_socios_vacios_con_clave_sii_es_sin_socios(self):
        ev = self._socios_vacios("password")
        self.assertTrue(ev["compuertas"]["G2"]["pasa"])

    def test_sin_terceros_que_verifiquen_ventas(self):
        for f in ("PK", "FA"):
            self.exp["fuentes"][f] = {"estado": FALLIDA, "motivo": "timeout_o_red", "partes": {}, "crudo": {}}
        ev = riesgo.evaluar_pyme(self.exp)
        self.assertEqual(ev["estado"], "sin_calificacion")
        ids = [f["id"] for f in ev["faltantes"]]
        self.assertIn("G3-verificable", ids)
        self.assertIn("G1-representante", ids)

    def _persona_natural(self, rut_kyc):
        # Persona natural con giro: el SII no le lista representantes.
        self.exp["pyme"]["rut"] = "12345678-5"
        self.exp["fuentes"]["KYC"]["crudo"]["representante"]["rut"] = rut_kyc
        fa = self.exp["fuentes"]["FA"]
        fa["crudo"]["representantes"] = {"status": "success", "code": 1, "data": {"representantes": []}}
        fa["partes"]["representantes"] = VACIA
        return riesgo.evaluar_pyme(self.exp)

    def test_persona_natural_que_entra_con_su_rut_se_representa(self):
        ev = self._persona_natural("12.345.678-5")
        self.assertTrue(ev["compuertas"]["G1"]["pasa"])
        self.assertNotIn("G1-representante", [f["id"] for f in ev["faltantes"]])

    def test_persona_natural_con_el_rut_de_otro_no_pasa(self):
        ev = self._persona_natural("9999999-9")
        self.assertFalse(ev["compuertas"]["G1"]["pasa"])

    def test_empresa_sin_representantes_no_pasa_aunque_entre_con_su_rut(self):
        self.exp["fuentes"]["KYC"]["crudo"]["representante"]["rut"] = self.exp["pyme"]["rut"]
        fa = self.exp["fuentes"]["FA"]
        fa["crudo"]["representantes"] = {"status": "success", "code": 1, "data": {"representantes": []}}
        fa["partes"]["representantes"] = VACIA
        ev = riesgo.evaluar_pyme(self.exp)
        self.assertFalse(ev["compuertas"]["G1"]["pasa"])

    def test_kyc_de_otra_persona(self):
        self.exp["fuentes"]["KYC"]["crudo"]["representante"]["rut"] = "9999999-9"
        ev = riesgo.evaluar_pyme(self.exp)
        self.assertFalse(ev["compuertas"]["G1"]["pasa"])


class TestRevision(unittest.TestCase):
    """Casos que encontró la revisión de arquitectura."""

    def setUp(self):
        self.exp = expediente_demo()

    def test_corte_invalido_no_usa_hoy(self):
        self.exp["corte"] = ""
        with self.assertRaises(riesgo.ExpedienteInvalido):
            riesgo.evaluar_pyme(self.exp)

    def test_busqueda_croma_no_hecha_no_es_cero_sanciones(self):
        for b in self.exp["fuentes"]["CR"]["crudo"]["busquedas"]:
            if b["rol"] == "socio" and b["tipo"] == "sancion_cmf":
                b.update(estado="no_consultada", motivo="cuota_reservada", resultados=[])
        v = {x["codigo"]: x for x in riesgo.evaluar_pyme(self.exp)["variables"]}
        self.assertIsNone(v["sanciones_socios"]["valor"])
        self.assertEqual(v["sanciones_socios"]["motivo_sin_dato"], "croma_no_consultado_o_parcial")

    def test_tgr_vacia_con_certificado_no_es_sin_deuda(self):
        fa = self.exp["fuentes"]["FA"]
        fa["crudo"]["perfil"]["data"]["company"]["authentication"] = "certificate"
        n = normalizar.normalizar(self.exp)
        self.assertIsNone(n["fa"]["deuda_tgr_sin_convenio"])

    def test_tgr_vacia_con_clave_sii_es_sin_deuda(self):
        n = normalizar.normalizar(self.exp)
        self.assertEqual(n["fa"]["deuda_tgr_sin_convenio"], 0)

    def test_margen_sin_compras_no_es_100(self):
        self.exp["fuentes"]["ERP"] = {"estado": VACIA, "motivo": "erp_no_conectado", "partes": {}, "crudo": {}}
        self.exp["fuentes"]["FA"]["partes"]["resumen_mensual"] = FALLIDA
        v = {x["codigo"]: x for x in riesgo.evaluar_pyme(self.exp)["variables"]}
        self.assertIsNone(v["margen_bruto"]["valor"])

    def test_salida_trae_version_de_scorecards(self):
        ev = riesgo.evaluar_pyme(self.exp)
        self.assertEqual(ev["version_scorecards"], scorecard.cargar_config()["version"])
        self.assertIn("variables_sin_dato", ev["areas"][0])

    def test_mejora_posible_en_ambas_direcciones(self):
        tramos = [{"hasta": 30, "puntos": 10}, {"hasta": 60, "puntos": 6}, {"puntos": 0}]
        self.assertEqual(scorecard.mejora_posible(1, tramos, 1)["hacia"], "bajar")
        tramos = [{"hasta": 0, "puntos": 0}, {"puntos": 10}]
        self.assertEqual(scorecard.mejora_posible(0, tramos, 1)["hacia"], "subir")

    def test_capas_puras_no_importan_obtencion(self):
        base = os.path.dirname(riesgo.__file__)
        for archivo in ("normalizar.py", "compuertas.py", "variables.py", "scorecard.py", "evaluar.py", "comun.py"):
            with open(os.path.join(base, archivo)) as f:
                self.assertNotIn("obtencion", f.read().split('"""', 2)[-1], archivo)


class TestScorecard(unittest.TestCase):
    def test_sin_dato_no_suma_cero(self):
        cfg = {"calidad": {"verificado": 1.0, "derivado": 0.8, "declarado": 0.6}, "cobertura_minima": 0.4,
               "areas": {"a": {"peso_global": 1, "variables": {
                   "x": {"peso": 1, "tramos": [{"hasta": 0, "puntos": 0}, {"puntos": 10}]},
                   "y": {"peso": 1, "tramos": [{"hasta": 0, "puntos": 0}, {"puntos": 10}]}}}}}
        vs = [{"codigo": "x", "valor": 5, "calidad": "verificado", "motivo_sin_dato": None},
              {"codigo": "y", "valor": None, "calidad": "verificado", "motivo_sin_dato": "sin_dato"}]
        a = scorecard.puntuar(vs, cfg)[0]
        self.assertEqual(a["puntaje"], 100.0)  # solo sobre lo que hay
        self.assertEqual(a["cobertura"], 0.5)
        self.assertEqual(a["confianza"], 0.5)

    def test_cobertura_baja_es_sin_dato(self):
        cfg = {"calidad": {"verificado": 1.0}, "cobertura_minima": 0.4,
               "areas": {"a": {"peso_global": 1, "variables": {
                   "x": {"peso": 1, "tramos": [{"puntos": 10}]}, "y": {"peso": 3, "tramos": [{"puntos": 10}]}}}}}
        vs = [{"codigo": "x", "valor": 1, "calidad": "verificado", "motivo_sin_dato": None}]
        a = scorecard.puntuar(vs, cfg)[0]
        self.assertTrue(a["sin_dato"])
        self.assertIsNone(a["puntaje"])

    def test_config_real_carga(self):
        cfg = scorecard.cargar_config()
        self.assertEqual(sum(a["peso_global"] for a in cfg["areas"].values()), 100)


class TestObtencion(unittest.TestCase):
    def test_sin_consentimiento_no_consulta(self):
        with self.assertRaises(riesgo.SinConsentimiento):
            riesgo.armar_expediente(PYME, consentimiento={}, usar_mocks=True)
        with self.assertRaises(riesgo.SinConsentimiento):  # sin alcance no se asume "todo"
            riesgo.armar_expediente(PYME, consentimiento={"aceptado_en": "x"}, usar_mocks=True)

    def test_alcance_vacio_no_consulta_nada(self):
        exp = riesgo.armar_expediente(PYME, consentimiento={"aceptado_en": "x", "alcance": []},
                                      corte=date(2026, 12, 6), usar_mocks=True)
        self.assertTrue(all(f["motivo"] == "fuera_del_consentimiento" for f in exp["fuentes"].values()))

    def test_declarado_en_pantalla_reemplaza_al_fixture(self):
        exp = riesgo.armar_expediente(PYME, consentimiento=CONSENT, corte=date(2026, 12, 6), usar_mocks=True,
                                      declarado={"monto_solicitado": 5_000_000, "plazo_meses": 12})
        self.assertEqual(exp["fuentes"]["DEC"]["crudo"]["monto_solicitado"], 5_000_000)

    def test_secretos_fuera_del_repr(self):
        texto = repr(riesgo.Conexiones(clave_sii="secreta", fapro_password="p4ss", croma_api_key="k3y"))
        for s in ("secreta", "p4ss", "k3y"):
            self.assertNotIn(s, texto)

    def test_fuera_de_alcance(self):
        exp = riesgo.armar_expediente(PYME, consentimiento=dict(CONSENT, alcance=["DEC", "KYC", "FA"]),
                                      corte=date(2026, 12, 6), usar_mocks=True)
        self.assertEqual(exp["fuentes"]["PK"]["motivo"], "fuera_del_consentimiento")

    def test_payku_pagina_y_concilia_en_ventanas_de_30_dias(self):
        payku.POR_PAGINA, original = 2, payku.POR_PAGINA
        try:
            def resp(metodo, url, q, c):
                if url.endswith("/transaction"):
                    return {"transaction": [{"id": str(i)} for i in range(2 if q["page"] < 3 else 1)]}
                return {"conciliation": []}
            http = HTTPFalso(resp)
            r = payku.obtener(http, "https://des.payku.cl/api", "tok", date(2026, 1, 1), date(2026, 3, 31))
        finally:
            payku.POR_PAGINA = original
        self.assertEqual(r["estado"], CONECTADA)
        self.assertEqual(len(r["crudo"]["transacciones"]), 5)
        ventanas = [c for m, u, q, c in http.llamadas if u.endswith("/conciliation")]
        for v in ventanas:
            self.assertLessEqual((date.fromisoformat(v["date_end"]) - date.fromisoformat(v["date_init"])).days, 29)
        self.assertEqual(ventanas[0]["date_init"], "2026-01-01")
        self.assertEqual(ventanas[-1]["date_end"], "2026-03-31")

    def test_payku_token_rechazado(self):
        http = HTTPFalso(lambda *a: ErrorFuente("credencial_rechazada"))
        r = payku.obtener(http, "x", "tok", date(2026, 1, 1), date(2026, 1, 31))
        self.assertEqual((r["estado"], r["motivo"]), (FALLIDA, "credencial_rechazada"))

    def _fapro_http(self, conectada=True, socios=None):
        def resp(metodo, url, q, c):
            if url.endswith("/login"):
                return {"data": {"accessToken": "t"}}
            if url.endswith("/estado"):
                return {"status": "success", "data": {"conectada": conectada}}
            if url.endswith("/company/socios"):
                return {"status": "success", "data": {"Socios": socios or []}}
            return {"status": "success", "data": {"x": 1}}
        return HTTPFalso(resp)

    def test_fapro_sin_enrolar_y_sin_clave(self):
        http = self._fapro_http(conectada=False)
        r = fapro.obtener(fapro.SesionFapro(http, "e", "p"), "77.123.456-7", "X", date(2026, 1, 1), date(2026, 11, 30))
        self.assertEqual((r["estado"], r["motivo"]), (FALLIDA, "sin_enrolar"))

    def test_fapro_enrola_sin_guardar_la_clave(self):
        http = self._fapro_http(conectada=False)
        r = fapro.obtener(fapro.SesionFapro(http, "e", "p"), "77123456-7", "X", date(2026, 1, 1), date(2026, 11, 30),
                          clave_sii="secreta")
        self.assertTrue(r["crudo"]["enrolada_ahora"])
        self.assertNotIn("secreta", str(r))
        self.assertEqual(r["partes"]["socios"], VACIA)
        self.assertEqual(sum(1 for m, u, *_ in http.llamadas if u.endswith("/login")), 1)  # un solo token
        self.assertEqual(sum(1 for m, u, *_ in http.llamadas if "boletas_venta" in u), 12)

    def test_fapro_rut_formateado(self):
        self.assertEqual(fapro.formatear_rut("77.123.456-k"), "77123456-K")
        self.assertEqual(fapro.formatear_rut("771234567"), "77123456-7")

    def test_croma_usa_cache_y_reserva_cuota(self):
        http = HTTPFalso(lambda *a: {"results": []})
        cache = croma.CacheCroma()
        personas = [{"nombre": "Panadería Los Aromos SpA", "rol": "razon_social"}]
        croma.obtener(http, "k", personas, cache)
        n = len(http.llamadas)
        croma.obtener(http, "k", personas, cache)
        self.assertEqual(len(http.llamadas), n)  # segunda vez, todo desde la caché
        ruta = croma.ENDPOINTS["sancion_cmf"]
        cache.datos["uso"][cache._dia()] = {ruta: croma.CUOTA_DIARIA - 5}
        r = croma.obtener(http, "k", [{"nombre": "Otro Socio", "rol": "socio"}], cache)
        self.assertEqual(r["partes"]["socio:sancion_cmf"], FALLIDA)

    def test_personas_para_croma_desde_fixture(self):
        exp = expediente_demo()
        p = personas_para_croma(PYME["razon_social"], exp["fuentes"]["FA"], exp["fuentes"]["KYC"])
        roles = [x["rol"] for x in p]
        self.assertEqual(roles.count("socio"), 3)
        self.assertIn("INVERSIONES DEL SUR SPA", [x["nombre"] for x in p])


if __name__ == "__main__":
    unittest.main()
