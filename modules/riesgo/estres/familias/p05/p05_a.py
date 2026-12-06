import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P05", "a")

# 1 desembolso de un préstamo disfrazado de venta, antes del corte; caja real corta y cuota alta
r = base.nuevo_set("P05", "a", 1, "desembolso-glosa-disfrazada", semilla=5101, rubro="comercio",
                   ventas=9_000_000, cuota_rel=0.12, monto_rel=1.2, saldo_rel=0.15,
                   banco_extra=[{"tipo": "desembolso", "monto": 12_000_000, "mes": "2026-10",
                                 "glosa": "abono venta mayorista", "en_erp": False}],
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Comercio con cuota pesada y caja corta que recibe en octubre 12 millones de un préstamo con glosa de venta; el banco se ve más grande que el negocio.",
                   fenomenos=["desembolso con glosa disfrazada", "entradas infladas en el banco"], senales_esperadas=["T1"], gemelo=None)

# 2 y 3 gemelos: con y sin aporte de socio que infla el banco; el negocio es el mismo
for n, slug, aporte in ((2, "sin-aporte-de-socio", False), (3, "con-aporte-de-socio", True)):
    kw = {}
    if aporte:
        kw["banco_extra"] = [{"tipo": "aporte_socio", "monto": 9_000_000, "mes": "2026-09",
                              "glosa": "transferencia socio", "en_erp": True, "concepto_erp": "aporte socio"}]
    r = base.nuevo_set("P05", "a", n, slug, semilla=5102, rubro="ferreteria",
                       ventas=8_000_000, cuota_rel=0.15, monto_rel=1.2, saldo_rel=0.2,
                       futuro={"tendencia": -0.15}, **kw)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Ferretería con cuota alta y caja corta, {'con' if aporte else 'sin'} un aporte de socio de 9 millones en septiembre que sube las entradas del banco; la economía real es idéntica.",
                       fenomenos=["aporte de socio que maquilla el banco" if aporte else "sin maquillaje"],
                       senales_esperadas=["T1"] if aporte else [],
                       gemelo=None if n == 2 else {"de": "P05-a2", "factor": "aporte de socio", "mas_riesgoso": "igual"})

# 4 traspaso propio entre cuentas, y Payku que no llega al banco
r = base.nuevo_set("P05", "a", 4, "traspaso-propio-y-payku-desviado", semilla=5104, rubro="restaurante",
                   ventas=10_000_000, cuota_rel=0.1, monto_rel=1.1, saldo_rel=0.3, pk_share=0.5,
                   payku_no_llega=0.5,
                   banco_extra=[{"tipo": "traspaso_propio", "monto": 7_000_000, "mes": "2026-10",
                                 "glosa": "traspaso cuenta personal", "en_erp": False}],
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Restaurante que mueve 7 millones desde otra cuenta propia y cuya mitad de Payku va a una cuenta que no es la del banco conectado; las entradas del banco no calzan con lo que dice la pasarela.",
                   fenomenos=["traspaso propio como entrada", "Payku que no llega al banco"], senales_esperadas=["T2"], gemelo=None)

# 5 declara 0 al SII en varios meses, con caja ajustada
r = base.nuevo_set("P05", "a", 5, "declara-cero-al-sii", semilla=5105, rubro="servicios_ti",
                   ventas=7_000_000, cuota_rel=0.1, monto_rel=1.0, saldo_rel=0.3,
                   declarado_factor=[1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                   futuro={"tendencia": -0.05})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Servicios TI que dejó de declarar ventas al SII los últimos nueve meses (declara 0) mientras el banco y el ERP siguen moviendo lo mismo; margen y caja ajustados.",
                   fenomenos=["declarar 0 al SII", "ventas ocultas al fisco"], senales_esperadas=["T2", "T3"], gemelo=None)
