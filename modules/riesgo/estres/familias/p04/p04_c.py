import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P04", "c")

def oculta(monto, desde="2026-01"):
    return [{"tipo": "cuota_oculta", "monto": monto, "mes": desde, "glosa": "pago cuota",
             "en_erp": True, "concepto_erp": "gastos varios"}]

# 1 y 2 gemelos: restaurante con y sin cuota oculta anotada como gasto operativo en el ERP
for n, slug, con in ((1, "sin-cuota-en-gastos-varios", False), (2, "con-cuota-en-gastos-varios", True)):
    kw = {"banco_extra": oculta(1_500_000)} if con else {}
    r = base.nuevo_set("P04", "c", n, slug, semilla=4301, rubro="restaurante", ventas=10_000_000,
                       cuota_rel=0.06, monto_rel=1.0, saldo_rel=0.4, **kw)
    base.escribir_meta(r, complejidad="media",
        descripcion=f"Restaurante con cuota declarada chica; {'además paga 1,5 M/mes de un préstamo que el ERP anota como gastos varios' if con else 'sin deuda oculta'}; lo demás idéntico.",
        fenomenos=["cuota oculta como gasto operativo en ERP" if con else "sin deuda oculta"],
        senales_esperadas=["T1"] if con else [],
        gemelo=None if not con else {"de": "P04-c1", "factor": "deuda oculta en gastos varios", "mas_riesgoso": "P04-c2"})

# 3 ferretería: oculta en ERP pero con holgura (ventas altas, caja alta): el factor no la hunde
r = base.nuevo_set("P04", "c", 3, "oculta-con-holgura", semilla=4303, rubro="ferreteria", ventas=14_000_000,
                   tendencia=0.12, cuota_rel=0.04, monto_rel=0.8, saldo_rel=1.5,
                   banco_extra=oculta(600_000))
base.escribir_meta(r, complejidad="media",
    descripcion="Ferretería con cuota oculta modesta (600 mil como gastos varios) frente a ventas de 14 M, caja amplia y crecimiento; la deuda oculta existe pero no compromete el pago.",
    fenomenos=["cuota oculta en ERP", "holgura de caja"], senales_esperadas=[], gemelo=None)

# 4 construcción: oculta grande, ventas en caída, destino refinanciar
r = base.nuevo_set("P04", "c", 4, "oculta-grande-en-caida", semilla=4304, rubro="construccion",
                   ventas=9_000_000, tendencia=-0.05, caida_trimestre=0.85, cuota_rel=0.08,
                   monto_rel=1.5, saldo_rel=0.25,
                   banco_extra=oculta(2_000_000, "2026-02"),
                   futuro={"tendencia": -0.15})
base.escribir_meta(r, complejidad="media",
    descripcion="Constructora que arrastra deuda declarada y paga 2 M/mes ocultos como gastos varios; ventas cayendo 15 % en el último trimestre y caja corta.",
    fenomenos=["cuota oculta en ERP", "ventas en caída"],
    senales_esperadas=["T1", "ventas_en_caida"], gemelo=None)

# 5 servicios TI: apalancamiento declarado alto pero transparente, flujo estable
r = base.nuevo_set("P04", "c", 5, "apalancado-transparente", semilla=4305, rubro="servicios_ti",
                   ventas=12_000_000, cuota_rel=0.20, deuda_rel=4.0, monto_rel=0.7, saldo_rel=0.9)
base.escribir_meta(r, complejidad="media",
    descripcion="Servicios TI con deuda declarada alta (cuota 20 % de ventas) pero toda visible y bien declarada; flujo estable y caja razonable.",
    fenomenos=["apalancamiento alto declarado", "sin deuda oculta"], senales_esperadas=["no_cubre_cuota"], gemelo=None)
