import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P07", "d")

# 1-2: servicios TI, gemelos en concentración de clientes y cobranza (misma semilla).
TI = dict(semilla=7401, rubro="servicios_ti", ventas=25_000_000, cuota_rel=0.10, monto_rel=1.2, saldo_rel=0.5)
r = base.nuevo_set("P07", "d", 1, "ti-cliente-dominante-cobro-75", clientes=(0.72, 0.14, 0.09, 0.05),
                   dias_cobro=75, futuro={"pierde_cliente": {"mes": 5, "fraccion": 0.6}}, **TI)
base.escribir_meta(r, complejidad="media",
    descripcion="Servicios TI de 25 M: un cliente con 72 % de las facturas, cobro a 75 días, cuota 10 %, caja 0,5 mes; el cliente grande se reduce en el mes 5.",
    fenomenos=["concentración de clientes", "cobranza larga", "pérdida de cliente"],
    senales_esperadas=["no_cubre_cuota"],
    gemelo={"de": "P07-d2", "factor": "concentración y cobranza", "mas_riesgoso": "P07-d1"})
r = base.nuevo_set("P07", "d", 2, "ti-clientes-repartidos-cobro-30", dias_cobro=30,
                   futuro={"pierde_cliente": {"mes": 5, "fraccion": 0.6}}, **TI)
base.escribir_meta(r, complejidad="media",
    descripcion="Mismos 25 M de servicios TI y misma semilla que d1, con clientes repartidos y cobro a 30 días.",
    fenomenos=["clientes repartidos", "cobranza normal"],
    senales_esperadas=[],
    gemelo={"de": "P07-d1", "factor": "concentración y cobranza", "mas_riesgoso": "P07-d1"})

# 3-4: construcción, gemelos en caja.
CO = dict(semilla=7403, rubro="construccion", ventas=60_000_000, cuota_rel=0.15, monto_rel=1.0,
          clientes=(0.80, 0.10, 0.06, 0.04), dias_cobro=90, futuro={"tendencia": -0.15})
r = base.nuevo_set("P07", "d", 3, "construccion-cobro-90-caja-corta", saldo_rel=0.2, **CO)
base.escribir_meta(r, complejidad="media",
    descripcion="Constructora de 60 M, un mandante con 80 %, cobro a 90 días, cuota 15 %, caja de 0,2 mes y futuro a la baja.",
    fenomenos=["construcción", "concentración", "cobranza 90 días", "caja corta", "futuro a la baja"],
    senales_esperadas=["no_cubre_cuota"],
    gemelo={"de": "P07-d4", "factor": "caja inicial", "mas_riesgoso": "P07-d3"})
r = base.nuevo_set("P07", "d", 4, "construccion-cobro-90-caja-holgada", saldo_rel=1.5, **CO)
base.escribir_meta(r, complejidad="media",
    descripcion="Igual a d3 (misma semilla) pero con caja de 1,5 meses de ventas.",
    fenomenos=["construcción", "concentración", "cobranza 90 días", "caja holgada"],
    senales_esperadas=["no_cubre_cuota"],
    gemelo={"de": "P07-d3", "factor": "caja inicial", "mas_riesgoso": "P07-d3"})

# 5: alta. Escala grande, glosas engañosas y deuda oculta.
r = base.nuevo_set("P07", "d", 5, "ti-gran-escala-glosas-enganosas", semilla=7405, rubro="servicios_ti",
    ventas=450_000_000, clientes=(0.65, 0.20, 0.10, 0.05), dias_cobro=80, cuota_rel=0.06, declara_cuota=0.5,
    monto_rel=1.0, saldo_rel=0.25, futuro={"tendencia": -0.12, "volatilidad": 1.3},
    conceptos={"cuota": "pago proveedor software", "factoring": "servicios profesionales", "retiro": "anticipo clientes"},
    cedido=0.15,
    banco_extra=[{"tipo": "cuota_oculta", "monto": 25_000_000, "mes": "2026-01", "glosa": "licencias cloud anual", "en_erp": False}])
base.escribir_meta(r, complejidad="alta",
    descripcion="Servicios TI de 450 M mensuales: cliente de 65 %, cobro a 80 días, 15 % de ventas cedido a factoring con glosa 'servicios profesionales', cuota declarada a medias y una cuota oculta en el banco rotulada como licencias.",
    fenomenos=["escala grande", "glosas engañosas", "factoring escondido", "cuota oculta", "concentración", "cobranza larga"],
    senales_esperadas=["no_cubre_cuota", "capacidad_sin_verificar"],
    gemelo=None)
