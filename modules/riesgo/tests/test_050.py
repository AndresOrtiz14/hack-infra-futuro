"""Pruebas de la versión 0.5.0 (Danilo, 06-12, con Marco durmiendo): el banco por Fintoc (BA), el filtro con una
fuente de cobros (Payku o el banco), lo que falta por la pyme baja el global, y calzar con el SII suma.
Desde la raíz:

    python3 -m unittest discover -s modules/riesgo/tests -v
"""
from __future__ import annotations

import copy
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

import riesgo  # noqa: E402
from riesgo import calificacion, entrevista, normalizar, variables  # noqa: E402
from riesgo.comun import CONECTADA  # noqa: E402
from riesgo.evaluar import SCORECARDS  # noqa: E402
from riesgo.obtencion.fuente import resultado  # noqa: E402

PYME = {"rut": "77123456-7", "razon_social": "PANADERIA LOS AROMOS SPA", "slug": "panaderia-los-aromos"}
CORTE = date(2026, 12, 6)
IVA = 0.19


def expediente(alcance=None):
    alc = list(riesgo.FUENTES) if alcance is None else alcance
    return riesgo.armar_expediente(PYME, consentimiento={"alcance": alc, "aceptado_en": "2026-12-06T08:00:00Z"},
                                   corte=CORTE, usar_mocks=True)


def mov(monto, fecha, descripcion, rut=None, nombre=None, pendiente=False):
    contra = {"holder_id": rut, "holder_name": nombre, "number": "****0001", "institution": {"id": "cl_banco_x"}}
    return {"id": f"mov_{fecha}_{abs(monto)}_{descripcion[:6]}", "object": "movement", "amount": monto,
            "currency": "CLP", "description": descripcion, "post_date": f"{fecha}T12:00:00Z",
            "transaction_date": f"{fecha}T12:00:00Z", "type": "transfer", "pending": pendiente,
            "sender_account": contra if monto >= 0 else None, "recipient_account": contra if monto < 0 else None}


def con_banco(exp, factor=1.0, extra=()):
    """Pone en el expediente una cuenta de Fintoc cuyas entradas son las ventas declaradas al SII × 1,19 × factor,
    con egresos del 80 % de lo que entra."""
    exp = copy.deepcopy(exp)
    fa = normalizar.normalizar(exp)["fa"]["ventas_mes"]
    movs = list(extra)
    for m, v in fa.items():
        if v:
            entra = round(v * (1 + IVA) * factor)
            movs.append(mov(entra, f"{m}-15", "TRANSFERENCIA DE CLIENTES", "11111111-1", "CLIENTE"))
            movs.append(mov(-round(entra * 0.8), f"{m}-20", "PAGO PROVEEDORES", "22222222-2", "PROVEEDOR"))
    exp["fuentes"]["BA"] = resultado(CONECTADA, {
        "cuentas": [{"id": "acc_1", "type": "checking_account", "currency": "CLP", "number": "****1234",
                     "balance": {"available": 3_000_000, "current": 3_000_000}}],
        "movimientos": movs, "truncado": False}, desde="2025-11-01", hasta="2026-11-30", mock=True)
    return exp


def sin(exp, *fuentes):
    """Como si la pyme no hubiera autorizado esas fuentes."""
    exp = copy.deepcopy(exp)
    for f in fuentes:
        exp["fuentes"][f] = resultado("vacia", motivo="fuera_del_consentimiento", mock=True)
    return exp


def vs(ev):
    return {v["codigo"]: v for v in ev["variables"]}


def activos(ev):
    return {d["id"]: d for d in ev["disparadores"] if d["activo"]}


class TestNormalizarBanco(unittest.TestCase):
    def test_entradas_salidas_payku_efectivo_y_lo_que_no_es_venta(self):
        movs = [
            mov(1_190_000, "2026-03-05", "TRANSFERENCIA DE CLIENTES", "11111111-1", "CLIENTE"),
            mov(500_000, "2026-03-06", "ABONO PAYKU SPA", "76000000-0", "PAYKU SPA"),
            mov(300_000, "2026-03-07", "DEPOSITO EN EFECTIVO"),
            mov(5_000_000, "2026-03-08", "DESEMBOLSO PRESTAMO COMERCIAL", "97000000-0", "BANCO X"),
            mov(2_000_000, "2026-03-09", "TRASPASO DESDE CTA AHORRO", "77.123.456-7", "PANADERIA LOS AROMOS"),
            mov(-2_000_000, "2026-03-10", "TRASPASO A CTA AHORRO", "77123456-7", "PANADERIA LOS AROMOS"),
            mov(-800_000, "2026-03-11", "PAGO PROVEEDORES", "22222222-2", "PROVEEDOR"),
            mov(9_999_999, "2026-03-12", "TRANSFERENCIA DE CLIENTES", "11111111-1", "CLIENTE", pendiente=True),
        ]
        f = resultado(CONECTADA, {"cuentas": [{"balance": {"current": 1_000}}], "movimientos": movs})
        b = normalizar.banco(f, ["2026-03"], PYME["rut"])
        self.assertEqual(b["entradas_mes"]["2026-03"], 1_190_000 + 500_000 + 300_000)
        self.assertEqual(b["salidas_mes"]["2026-03"], 800_000)
        self.assertEqual(b["flujo_mes"]["2026-03"], 1_990_000 - 800_000)
        self.assertEqual(b["payku_mes"]["2026-03"], 500_000)
        self.assertEqual(b["efectivo_mes"]["2026-03"], 300_000)
        self.assertEqual(b["prestamos_mes"]["2026-03"], 5_000_000)
        self.assertEqual(b["saldo"], 1_000)
        self.assertEqual(b["meses_con_movimientos"], 1)

    def test_sin_rut_de_la_pyme_el_traspaso_cuenta(self):
        movs = [mov(2_000_000, "2026-03-09", "TRASPASO", "77123456-7", "PANADERIA LOS AROMOS")]
        b = normalizar.banco(resultado(CONECTADA, {"movimientos": movs}), ["2026-03"])
        self.assertEqual(b["entradas_mes"]["2026-03"], 2_000_000)

    def test_sin_movimientos(self):
        b = normalizar.banco(resultado(CONECTADA, {"movimientos": []}), ["2026-03"])
        self.assertIsNone(b["entradas_mes"])
        self.assertEqual(b["meses_con_movimientos"], 0)


class TestFiltroCobros(unittest.TestCase):
    def filtro(self, **estados):
        fuentes = {f: {"estado": estados.get(f, CONECTADA)} for f in riesgo.FUENTES}
        return entrevista.filtro({"estado": "segunda_calificacion", "compuertas": {}, "faltantes": [],
                                  "fuentes": fuentes}, SCORECARDS)

    def test_basta_el_banco(self):
        self.assertTrue(self.filtro(PK="vacia")["pasa"])

    def test_basta_payku(self):
        self.assertTrue(self.filtro(BA="vacia")["pasa"])

    def test_sin_erp_no_se_excluye(self):
        self.assertTrue(self.filtro(ERP="vacia")["pasa"])

    def test_sin_payku_ni_banco_no_pasa(self):
        r = self.filtro(PK="vacia", BA="fallida")
        self.assertFalse(r["pasa"])
        self.assertIn("ninguna fuente de cobros conectada (PK o BA)", r["motivos"])

    def test_el_sii_y_croma_siguen_obligatorios(self):
        for f in ("FA", "CR"):
            with self.subTest(fuente=f):
                self.assertFalse(self.filtro(**{f: "vacia"})["pasa"])


class TestFaltasBajanElGlobal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente()
        cls.base = riesgo.evaluar_pyme(cls.exp)

    def test_con_todo_no_cambia(self):
        cal = self.base["calificacion"]
        self.assertEqual(cal["cobertura_datos"], 1.0)
        # 0.5.2: el piso no cambia nada; el tope de capacidad (aparte) sí puede bajar el global final
        self.assertEqual(cal["global_sin_tope"], cal["global_con_datos"])

    def test_sin_erp_baja(self):
        cal = riesgo.evaluar_pyme(sin(self.exp, "ERP"))["calificacion"]
        self.assertLess(cal["cobertura_datos"], 1.0)
        self.assertLess(cal["global"], cal["global_con_datos"])
        self.assertTrue(any("faltan datos que dependen de la pyme" in m for m in cal["motivos"]))

    def test_sin_payku_con_banco_no_castiga_lo_de_cobros(self):
        ev = riesgo.evaluar_pyme(sin(con_banco(self.exp), "PK"))
        solo_pk = [v for v in ev["variables"] if v["valor"] is None and v["fuente"] == "PK"]
        self.assertTrue(solo_pk)
        self.assertFalse(any(v["falta_castiga"] for v in solo_pk))

    def test_falta_castiga(self):
        v = vs(riesgo.evaluar_pyme(sin(self.exp, "ERP")))
        self.assertTrue(v["dso"]["falta_castiga"])  # cuentas por cobrar: solo las da el ERP
        self.assertFalse(vs(self.base)["dso"]["falta_castiga"])

    def test_nunca_sube_un_puntaje_bajo_el_piso(self):
        cfg = copy.deepcopy(SCORECARDS)
        areas = [{"area": "a", "peso_global": 50, "confianza": 1.0, "puntaje_ajustado": 20.0, "cobertura_castiga": 0.5},
                 {"area": "b", "peso_global": 50, "confianza": 1.0, "puntaje_ajustado": 30.0, "cobertura_castiga": 1.0}]
        cal = calificacion.primera(areas, [], True, cfg)
        self.assertEqual(cal["global_con_datos"], 25.0)
        self.assertEqual(cal["global"], 25.0)  # piso 40 > 25: se queda en 25, no sube

    def test_la_formula(self):
        areas = [{"area": "a", "peso_global": 50, "confianza": 1.0, "puntaje_ajustado": 80.0, "cobertura_castiga": 0.5},
                 {"area": "b", "peso_global": 50, "confianza": 1.0, "puntaje_ajustado": 80.0, "cobertura_castiga": 1.0}]
        cal = calificacion.primera(areas, [], True, SCORECARDS)
        piso = SCORECARDS["calificacion"]["faltas"]["piso"]
        self.assertEqual(cal["cobertura_datos"], 0.75)
        self.assertEqual(cal["global"], round(0.75 * 80 + 0.25 * piso, 1))


class TestBancoEnLasVariables(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente()

    def test_flujo_y_caja_salen_del_banco_sin_erp(self):
        v = vs(riesgo.evaluar_pyme(sin(con_banco(self.exp), "ERP")))
        self.assertIsNotNone(v["flujo_neto_mes"]["valor"])
        self.assertIn("BA", v["flujo_neto_mes"]["fuente"].split("+"))
        self.assertEqual(v["caja_hoy"]["valor"], 3_000_000)
        self.assertIn("BA", v["caja_hoy"]["fuente"].split("+"))

    def test_sin_erp_ni_banco_no_hay_flujo(self):
        v = vs(riesgo.evaluar_pyme(sin(self.exp, "ERP")))
        self.assertIsNone(v["flujo_neto_mes"]["valor"])

    def test_banco_contra_el_sii(self):
        v = vs(riesgo.evaluar_pyme(con_banco(self.exp)))
        self.assertAlmostEqual(v["x_banco_vs_sii"]["valor"], 1.0, places=2)
        self.assertAlmostEqual(v["x_banco_vs_sii_max_mes"]["valor"], 1.0, places=2)


class TestCoherenciaConElSii(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente()

    def test_calzar_suma_puntos(self):
        ev = riesgo.evaluar_pyme(con_banco(self.exp))
        c = vs(ev)["coherencia_con_sii"]
        self.assertEqual(c["valor"], 1.0)
        self.assertEqual(c["chequeos"], 4)  # Payku, ERP, compras y banco
        flujo = next(a for a in ev["areas"] if a["area"] == "flujo_de_caja")
        aporte = next(x for x in flujo["aportes"] if x["codigo"] == "coherencia_con_sii")
        self.assertEqual(aporte["puntos"], aporte["puntos_max"])

    def test_el_banco_que_no_calza_baja_la_coherencia_y_no_la_sube(self):
        calza = vs(riesgo.evaluar_pyme(con_banco(self.exp)))["coherencia_con_sii"]["valor"]
        no_calza = vs(riesgo.evaluar_pyme(con_banco(self.exp, factor=1.5)))["coherencia_con_sii"]["valor"]
        self.assertLess(no_calza, calza)

    def test_sin_fuentes_para_cruzar_no_hay_dato(self):
        v = vs(riesgo.evaluar_pyme(sin(self.exp, "ERP", "PK")))
        self.assertIsNone(v["coherencia_con_sii"]["valor"])


class TestDisparadores050(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.exp = expediente()

    def test_t1_por_el_banco_sin_payku(self):
        ev = riesgo.evaluar_pyme(sin(con_banco(self.exp, factor=1.30), "PK"))
        t1 = activos(ev).get("T1")
        self.assertIsNotNone(t1)
        filas = [f for f in ev["faltantes"] if f["disparador"] == "T1"]
        self.assertEqual([f["evidencia"]["fuente"] for f in filas], ["BA+FA"])
        self.assertEqual(filas[0]["variable"], "x_banco_vs_sii")

    def test_t1_por_el_banco_con_payku_que_calza(self):
        # cobra poco por Payku y el resto por transferencia: Payku no muestra la diferencia, el banco sí
        self.assertIn("T1", activos(riesgo.evaluar_pyme(con_banco(self.exp, factor=1.30))))

    def test_banco_que_calza_no_dispara_t1(self):
        self.assertNotIn("T1", activos(riesgo.evaluar_pyme(sin(con_banco(self.exp), "PK"))))

    def test_t12_cobros(self):
        ev = riesgo.evaluar_pyme(sin(self.exp, "PK"))  # el demo no trae banco
        ids = [f["id"] for f in ev["faltantes"] if f["disparador"] == "T12"]
        self.assertIn("T12-cobros", ids)
        self.assertNotIn("T12-PK", ids)

    def test_t12_sin_payku_con_banco_no_pide_cobros(self):
        ev = riesgo.evaluar_pyme(sin(con_banco(self.exp), "PK"))
        self.assertNotIn("T12-cobros", [f["id"] for f in ev["faltantes"]])

    def test_siempre_los_13(self):
        ev = riesgo.evaluar_pyme(sin(con_banco(self.exp, factor=1.30), "PK", "ERP"))
        self.assertEqual(sorted(d["id"] for d in ev["disparadores"]), sorted(f"T{i}" for i in range(1, 14)))


class TestVersion(unittest.TestCase):
    def test_version(self):
        ev = riesgo.evaluar_pyme(expediente())
        self.assertEqual(ev["version_modelo"], "0.5.3")
        self.assertIn("BA", riesgo.FUENTES)


if __name__ == "__main__":
    unittest.main()
