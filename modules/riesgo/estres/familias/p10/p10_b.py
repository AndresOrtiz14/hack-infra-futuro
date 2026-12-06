import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P10", "b")

def mk(n, slug, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P10", "b", n, slug, **p)
    base.escribir_meta(r, complejidad="baja", descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# Trío (escalera de volatilidad): misma semilla y negocio; solo cambia el ruido mensual de las ventas.
T = dict(semilla=1011, rubro="restaurante", ventas=10_000_000, monto=8_000_000, cuota=1_500_000, saldo_rel=0.3)
mk(1, "restaurante-ruido-bajo", "Restaurante con ventas estables (ruido 3 %) que pide 8 M con cuota vigente de 1,5 M.",
   ["ventas estables"], [], ruido=0.03, **T)
mk(2, "restaurante-ruido-medio", "Igual a b1 (semilla 1011) salvo ruido mensual de 12 %.",
   ["volatilidad media"], [],
   gemelo={"de": "P10-b1", "factor": "ruido de ventas (3 % vs 12 %)", "mas_riesgoso": "P10-b2"},
   ruido=0.12, **T)
mk(3, "restaurante-ruido-alto", "Igual a b1 (semilla 1011) salvo ruido mensual de 30 %.",
   ["volatilidad alta"], [],
   gemelo={"de": "P10-b2", "factor": "ruido de ventas (12 % vs 30 %)", "mas_riesgoso": "P10-b3"},
   ruido=0.30, **T)

# Par de préstamo oculto: misma pyme; el banco muestra una cuota que el ERP y la declaración no tienen.
H = dict(semilla=1014, rubro="servicios_ti", ventas=12_000_000, monto=10_000_000, cuota=1_000_000, saldo_banco=8_000_000)
mk(4, "servicios-sin-prestamo-oculto", "Servicios TI con cuota vigente declarada de 1 M y sin otros préstamos.",
   ["sin préstamo oculto"], [], **H)
mk(5, "servicios-prestamo-oculto", "Igual a b4 (semilla 1014) salvo un préstamo oculto de 3 M/mes en el banco, ausente del ERP y de la declaración.",
   ["préstamo oculto"], ["T1"],
   gemelo={"de": "P10-b4", "factor": "préstamo oculto (0 vs 3 M/mes)", "mas_riesgoso": "P10-b5"},
   banco_extra=[{"tipo": "cuota_oculta", "monto": 3_000_000, "mes": "2026-01", "glosa": "cuota credito", "en_erp": False}], **H)
