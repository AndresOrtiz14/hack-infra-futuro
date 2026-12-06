import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P10", "c")

def mk(n, slug, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P10", "c", n, slug, **p)
    base.escribir_meta(r, complejidad="media", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# Trío (escalera de concentración del cliente principal): misma semilla; solo cambia el reparto de las facturas.
# En los tres el cliente principal se va en el mes 4 (futuro oculto); cuanto más pesa, más duele.
T = dict(semilla=1031, rubro="servicios_ti", ventas=12_000_000, share_factura=0.9, cuota=2_000_000, monto=10_000_000,
         saldo_rel=0.5, futuro={"pierde_cliente": {"mes": 4, "fraccion": 1.0}})
mk(1, "servicios-cliente-repartido", "Servicios TI con facturas repartidas (cliente principal 25 %), cuota vigente 2 M, pide 10 M.",
   ["cartera de clientes repartida", "pérdida futura del cliente principal absorbible"], [],
   clientes=(0.25, 0.25, 0.25, 0.25), **T)
mk(2, "servicios-cliente-dominante", "Igual a c1 (semilla 1031) salvo que el cliente principal pesa 60 % de las facturas.",
   ["cliente principal dominante", "pérdida futura del cliente principal dolorosa"], [],
   gemelo={"de": "P10-c1", "factor": "concentración del cliente principal (25 % vs 60 %)", "mas_riesgoso": "P10-c2"},
   clientes=(0.60, 0.20, 0.12, 0.08), **T)
mk(3, "servicios-cliente-unico", "Igual a c1 (semilla 1031) salvo que el cliente principal pesa 90 % de las facturas.",
   ["cliente único casi total", "pérdida futura del cliente principal crítica"], [],
   gemelo={"de": "P10-c2", "factor": "concentración del cliente principal (60 % vs 90 %)", "mas_riesgoso": "P10-c3"},
   clientes=(0.90, 0.05, 0.03, 0.02), **T)

# Par de atraso a proveedores: mismo negocio de caja ajustada; solo cambia la fracción de facturas pagadas tarde.
A = dict(semilla=1034, rubro="construccion", ventas=15_000_000, cuota=1_500_000, monto=12_000_000, saldo_rel=0.3,
         dias_cobro=45)
mk(4, "construccion-paga-al-dia", "Constructora de caja ajustada que paga a sus proveedores al día, cuota 1,5 M, pide 12 M.",
   ["proveedores pagados al día", "caja ajustada"], ["capacidad_sin_verificar"], prob_atraso=0.0, **A)
mk(5, "construccion-atraso-proveedores", "Igual a c4 (semilla 1034) salvo que 60 % de las facturas de proveedores se pagan 42 días tarde.",
   ["atraso sistemático a proveedores", "caja ajustada"], ["capacidad_sin_verificar"],
   gemelo={"de": "P10-c4", "factor": "atraso a proveedores (0 vs 60 % de facturas)", "mas_riesgoso": "P10-c5"},
   prob_atraso=0.6, **A)
