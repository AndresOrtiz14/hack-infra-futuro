import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P03", "d")

# 1 y 2 gemelos: venta de un activo en el pasado infla el flujo promedio de una pyme con DSCR real < 1
for n, slug, ev in ((1, "venta-activo-infla-flujo", [{"mes": "2026-07", "monto": 40_000_000, "glosa": "venta camioneta", "fuentes": ["ERP", "BA"], "factura": False}]),
                    (2, "sin-venta-activo", [])):
    r = base.nuevo_set("P03", "d", n, slug, semilla=3401, rubro="comercio", ventas=8_000_000,
                       gastos_fijos=700_000, cuota_rel=0.18, monto_rel=0.9, saldo_rel=0.2,
                       tendencia=0.0, eventos=ev)
    base.escribir_meta(r, complejidad="media",
                       descripcion=f"Comercio con cuota 18% y fijos altos, DSCR real bajo 1 y caja 0,2x; {'cobró 40 M únicos por venta de camioneta en jul-2026 que inflan el flujo promedio' if ev else 'sin ingreso extraordinario'}.",
                       fenomenos=["evento pasado que infla el flujo" if ev else "flujo real sin evento"],
                       senales_esperadas=["no_cubre_cuota"],
                       gemelo=None if ev else {"de": "P03-d1", "factor": "venta de activo pasada", "mas_riesgoso": "igual"})

# 3 contrato grande único en servicios TI con ventas a la baja
r = base.nuevo_set("P03", "d", 3, "contrato-unico-infla", semilla=3403, rubro="servicios_ti", ventas=9_000_000,
                   gastos_fijos=1_200_000, cuota_rel=0.15, monto_rel=1.0, saldo_rel=0.15, tendencia=-0.1,
                   caida_trimestre=0.85,
                   eventos=[{"mes": "2026-05", "monto": 25_000_000, "glosa": "contrato unico proyecto", "fuentes": ["ERP", "BA"], "factura": True}])
base.escribir_meta(r, complejidad="media",
                   descripcion="Servicios TI con fijos altos, cuota 15%, caja casi vacía y ventas -15% el último trimestre; un contrato único de 25 M (con factura, may-2026) hace parecer holgado el promedio.",
                   fenomenos=["contrato único facturado", "ventas en caída"],
                   senales_esperadas=["no_cubre_cuota", "ventas_en_caida"], gemelo=None)

# 4 cobro de seguro en un restaurante con DSCR real < 1
r = base.nuevo_set("P03", "d", 4, "seguro-cobrado-restaurante", semilla=3405, rubro="restaurante", ventas=10_000_000,
                   gastos_fijos=900_000, cuota_rel=0.2, monto_rel=0.8, saldo_rel=0.15, tendencia=0.0,
                   eventos=[{"mes": "2026-09", "monto": 18_000_000, "glosa": "indemnizacion seguro incendio", "fuentes": ["ERP", "BA"], "factura": False}])
base.escribir_meta(r, complejidad="media",
                   descripcion="Restaurante con cuota 20%, fijos 0,9 M y caja 0,15x; cobró 18 M de seguro por un siniestro en sep-2026, ingreso no recurrente que infla el último trimestre.",
                   fenomenos=["seguro cobrado", "evento pasado que infla el flujo"],
                   senales_esperadas=["no_cubre_cuota"], gemelo=None)

# 5 alta: varios eventos que se compensan (neto casi cero) en una constructora endeudada
r = base.nuevo_set("P03", "d", 5, "eventos-cruzados-pasados", semilla=3407, rubro="construccion", ventas=14_000_000,
                   gastos_fijos=400_000, cuota_rel=0.05, monto_rel=0.8, saldo_rel=0.8, dias_cobro=45,
                   tendencia=-0.05, caida_trimestre=0.92,
                   eventos=[{"mes": "2026-02", "monto": 30_000_000, "glosa": "venta maquinaria", "fuentes": ["ERP", "BA"], "factura": True},
                            {"mes": "2026-04", "monto": -22_000_000, "glosa": "compra grande de inventario", "fuentes": ["ERP", "BA"], "factura": False},
                            {"mes": "2026-07", "monto": 12_000_000, "glosa": "cobro seguro", "fuentes": ["BA"], "factura": False},
                            {"mes": "2026-09", "monto": -18_000_000, "glosa": "pago impuestos atrasados", "fuentes": ["ERP", "BA"], "factura": False}])
base.escribir_meta(r, complejidad="alta",
                   descripcion="Constructora con cobro a 45 días, cuota 5%, fijos 0,4 M, caja 0,8x y ventas levemente a la baja; cuatro eventos únicos pasados (venta de maquinaria +30 M, compra de inventario -22 M, seguro +12 M no facturado, impuestos atrasados -18 M) que se compensan casi a cero pero distorsionan meses concretos.",
                   fenomenos=["varios eventos que se compensan", "eventos con y sin factura", "ventas en caída"],
                   senales_esperadas=["ventas_en_caida"], gemelo=None)
