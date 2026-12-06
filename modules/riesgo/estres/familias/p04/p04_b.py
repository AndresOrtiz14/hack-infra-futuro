import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P04", "b")

# 1 declara la mitad de la cuota: economía real apretada
r = base.nuevo_set("P04", "b", 1, "declara-mitad-cuota", semilla=4201, rubro="comercio",
                   ventas=9_000_000, cuota_rel=0.20, declara_cuota=0.5, monto_rel=1.0, saldo_rel=0.3,
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Comercio con cuota real de 20 % de las ventas que declara solo la mitad en DEC; caja corta y ventas en baja.",
                   fenomenos=["cuota subdeclarada a la mitad", "apalancamiento real alto"], senales_esperadas=["T1"], gemelo=None)

# 2 y 3 gemelos: cuota declarada completa vs mitad (misma economía)
for n, slug, dc in ((2, "cuota-declarada-completa", 1.0), (3, "cuota-declarada-mitad", 0.5)):
    r = base.nuevo_set("P04", "b", n, slug, semilla=4202, rubro="servicios_ti",
                       ventas=8_000_000, cuota_rel=0.10, declara_cuota=dc, monto_rel=1.0, saldo_rel=0.5)
    base.escribir_meta(r, complejidad="baja",
                       descripcion=f"Servicios TI con cuota real de 10 % de las ventas; declara {'toda' if dc == 1.0 else 'la mitad de'} la cuota. La economía real es idéntica.",
                       fenomenos=["cuota declarada completa" if dc == 1.0 else "cuota subdeclarada a la mitad"],
                       senales_esperadas=[],
                       gemelo=None if n == 2 else {"de": "P04-b2", "factor": "cuota declarada", "mas_riesgoso": "igual"})

# 4 cuotas_vigentes_mes = 0 aunque paga cuotas financieras
r = base.nuevo_set("P04", "b", 4, "declara-cuota-cero", semilla=4204, rubro="ferreteria",
                   ventas=10_000_000, cuota_rel=0.18, declara_cuota=0.0, monto_rel=1.1, saldo_rel=0.25,
                   futuro={"tendencia": -0.1})
base.escribir_meta(r, complejidad="baja",
                   descripcion="Ferretería que declara cuotas vigentes = 0 pero paga 18 % de las ventas en cuotas financieras (ERP y banco); caja corta.",
                   fenomenos=["cuotas vigentes declaradas en 0 con pagos financieros"], senales_esperadas=["T1"], gemelo=None)

# 5 no declara el campo de cuota; negocio sano con cuota chica
r = base.nuevo_set("P04", "b", 5, "cuota-no-declarada", semilla=4205, rubro="almacen",
                   ventas=7_500_000, cuota_rel=0.05, declara_cuota=None, monto_rel=1.0, saldo_rel=0.8)
base.escribir_meta(r, complejidad="baja",
                   descripcion="Almacén sano con una cuota chica (5 % de las ventas) que no aparece porque el campo de cuotas no se declara.",
                   fenomenos=["campo de cuota ausente en DEC"], senales_esperadas=[], gemelo=None)
