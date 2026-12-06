import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P04", "d")

# 1 desembolsos + cuota oculta con flujo menor a la cuota
r = base.nuevo_set("P04", "d", 1, "flujo-bajo-cuota-deuda-creciente", semilla=4401, rubro="comercio",
                   ventas=9_000_000, cuota_rel=0.06, monto_rel=0.8, saldo_rel=0.25,
                   banco_extra=[
                       {"tipo": "desembolso", "monto": 6_000_000, "mes": "2026-03", "glosa": "abono", "en_erp": False},
                       {"tipo": "cuota_oculta", "monto": 1_500_000, "mes": "2026-04", "glosa": "pago cuota prestamo", "en_erp": False}],
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="media",
                   descripcion="Comercio con cuota declarada chica; en el banco entra un desembolso de 6 M en marzo y desde abril paga 1,5 M mensuales de una cuota que el ERP no ve. El flujo no cubre la cuota total.",
                   fenomenos=["desembolso oculto", "cuota oculta", "flujo menor que la cuota"], senales_esperadas=["T1"], gemelo=None)

# 2 y 3 gemelos: sin y con deuda creciente
for n, slug, oculta in ((2, "sin-deuda-creciente", False), (3, "con-deuda-creciente", True)):
    kw = {}
    if oculta:
        kw["banco_extra"] = [
            {"tipo": "desembolso", "monto": 5_000_000, "mes": "2026-02", "glosa": "abono", "en_erp": False},
            {"tipo": "cuota_oculta", "monto": 1_300_000, "mes": "2026-03", "glosa": "pago cuota prestamo", "en_erp": False}]
    r = base.nuevo_set("P04", "d", n, slug, semilla=4402, rubro="ferreteria",
                       ventas=8_000_000, cuota_rel=0.08, monto_rel=0.9, saldo_rel=0.3, **kw)
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Ferretería con cuota declarada moderada, {'con' if oculta else 'sin'} desembolso de 5 M y cuota oculta de 1,3 M mensuales; lo demás es idéntico.",
                       fenomenos=["desembolso y cuota oculta" if oculta else "sin deuda oculta"],
                       senales_esperadas=["T1"] if oculta else [],
                       gemelo=None if n == 2 else {"de": "P04-d2", "factor": "deuda oculta", "mas_riesgoso": "P04-d3"})

# 4 refinanciar con cuota oculta, tendencia a la baja
r = base.nuevo_set("P04", "d", 4, "apalancado-con-cuota-oculta", semilla=4404, rubro="restaurante",
                   ventas=7_000_000, cuota_rel=0.10, monto_rel=1.0, saldo_rel=0.3, deuda_rel=18,
                   banco_extra=[{"tipo": "cuota_oculta", "monto": 1_000_000, "mes": "2026-01", "glosa": "pago cuota prestamo", "en_erp": False}],
                   futuro={"tendencia": -0.15})
base.escribir_meta(r, complejidad="media",
                   descripcion="Restaurante ya apalancado (deuda declarada de 18 veces sus ventas mensuales) que paga además 1 M mensual de un préstamo que solo está en el banco; las ventas caen.",
                   fenomenos=["apalancamiento alto", "cuota oculta", "ventas en caída"], senales_esperadas=["T1"], gemelo=None)

# 5 alta: varias deudas ocultas a la vez
r = base.nuevo_set("P04", "d", 5, "varias-deudas-ocultas", semilla=4405, rubro="construccion",
                   ventas=12_000_000, cuota_rel=0.05, monto_rel=1.0, saldo_rel=0.15,
                   cedido=0.25, tgr_convenio={"total": 18_000_000, "cuota": 900_000, "atrasado": True},
                   banco_extra=[
                       {"tipo": "desembolso", "monto": 8_000_000, "mes": "2026-02", "glosa": "abono", "en_erp": False},
                       {"tipo": "cuota_oculta", "monto": 1_400_000, "mes": "2026-03", "glosa": "pago cuota prestamo", "en_erp": False},
                       {"tipo": "cuota_oculta", "monto": 700_000, "mes": "2026-05", "glosa": "leasing maquinaria", "en_erp": True, "concepto_erp": "gastos varios"}],
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Constructora con 25 % cedido a factoring, convenio TGR atrasado de 0,9 M, desembolso de 8 M, préstamo oculto de 1,4 M mensuales solo en el banco y leasing de 0,7 M disfrazado de gastos varios en el ERP; caja corta.",
                   fenomenos=["factoring", "convenio TGR atrasado", "cuota oculta en banco", "cuota oculta como gasto operativo", "desembolso oculto"],
                   senales_esperadas=["T1"], gemelo=None)
