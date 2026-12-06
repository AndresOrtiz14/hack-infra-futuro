import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P03", "e")

# 1 y 2 gemelos: heladeria con venta de camioneta (evento pasado) en pleno verano, con deuda; con y sin evento
for n, slug, evs in ((1, "heladeria-venta-camioneta-peak", [{"mes": "2026-01", "monto": 18_000_000, "glosa": "venta camioneta", "fuentes": ["ERP", "BA"], "factura": False}]),
                     (2, "heladeria-sin-evento", [])):
    r = base.nuevo_set("P03", "e", n, slug, semilla=3501, rubro="comercio", ventas=11_000_000,
                       estacional="heladeria", gastos_fijos=700_000, cuota_rel=0.07, monto_rel=0.9,
                       saldo_rel=0.25, eventos=evs, futuro={"tendencia": -0.05})
    base.escribir_meta(r, complejidad="alta",
        descripcion=f"Heladería muy estacional con fijos de 0,7 M y cuota de 7% de las ventas; {'vendió una camioneta por 18 M en enero (pico de verano) que infla el flujo promedio' if evs else 'sin evento: solo el verano'}. Entra al invierno con caja baja.",
        fenomenos=["evento pasado en el peak" if evs else "estacionalidad sin evento", "estacionalidad + deuda"],
        senales_esperadas=[],
        gemelo=None if evs else {"de": "P03-e1", "factor": "venta de activo en el peak", "mas_riesgoso": "igual"})

# 3 y 4 gemelos: jugueteria con pago atrasado de impuestos en enero vs sin
for n, slug, evs in ((3, "jugueteria-impuestos-atrasados", [{"mes": "2026-03", "monto": -14_000_000, "glosa": "pago impuestos atrasados", "fuentes": ["ERP", "BA"], "factura": False}]),
                     (4, "jugueteria-sin-impuestos", [])):
    r = base.nuevo_set("P03", "e", n, slug, semilla=3503, rubro="comercio", ventas=9_000_000,
                       estacional="jugueteria", gastos_fijos=500_000, cuota_rel=0.09, monto_rel=0.8,
                       saldo_rel=0.5, dias_cobro=45, eventos=evs, futuro={"tendencia": 0.0})
    base.escribir_meta(r, complejidad="alta",
        descripcion=f"Juguetería con alto pico de diciembre, deuda de 9% de ventas; {'pagó 14 M de impuestos atrasados en marzo, que deprimen el flujo observado' if evs else 'sin ese pago'}. Le toca otro valle antes del próximo peak.",
        fenomenos=["pago único que deprime el flujo" if evs else "estacionalidad sin evento", "estacionalidad + deuda"],
        senales_esperadas=[],
        gemelo=None if evs else {"de": "P03-e3", "factor": "pago de impuestos atrasados", "mas_riesgoso": "igual"})

# 5 turismo: varios eventos pasados (seguro cobrado, compra de inventario), deuda y conducta mala
r = base.nuevo_set("P03", "e", 5, "turismo-eventos-cruzados", semilla=3505, rubro="servicios_ti", ventas=10_000_000,
                   estacional="turismo", gastos_fijos=2_000_000, cuota_rel=0.20, deuda_rel=6.0, monto_rel=1.2,
                   saldo_rel=0.1, conducta={"perfil": "mala"},
                   eventos=[{"mes": "2026-02", "monto": 12_000_000, "glosa": "seguro cobrado", "fuentes": ["ERP", "BA"], "factura": False},
                            {"mes": "2026-06", "monto": -9_000_000, "glosa": "compra de inventario", "fuentes": ["ERP", "BA"], "factura": True}],
                   futuro={"tendencia": -0.15, "volatilidad": 1.4,
                           "recesion": {"inicio": 3, "meses": 4, "caida": 0.3}})
base.escribir_meta(r, complejidad="alta",
    descripcion="Operador turístico con fijos de 2 M, cuota de 20% y caja casi vacía; un seguro cobrado y una compra de inventario se compensan en el pasado y tapan una economía frágil; mala conducta y recesión futura.",
    fenomenos=["eventos pasados que se compensan", "estacionalidad + deuda"],
    senales_esperadas=["no_cubre_cuota"], gemelo=None)
