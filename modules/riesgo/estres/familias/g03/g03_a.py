import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G03", "a")

# (n, slug, n_meses, inicio, rubro, ventas, aviso)
CASOS = [
    (1, "un-mes-de-historia", 1, "2026-11-01", "almacen", 2_500_000, "advertir"),
    (2, "dos-meses-de-historia", 2, "2026-10-01", "panaderia", 5_000_000, "advertir"),
    (3, "tres-meses-de-historia", 3, "2026-09-01", "restaurante", 8_000_000, "advertir"),
    (4, "cuatro-meses-de-historia", 4, "2026-08-01", "servicios_ti", 6_000_000, "advertir"),
    (5, "cinco-meses-de-historia", 5, "2026-07-01", "ferreteria", 7_000_000, "informar"),
]

for n, slug, nm, inicio, rubro, ventas, aviso in CASOS:
    r = base.nuevo_set("G03", "a", n, slug, rubro=rubro, ventas=ventas, n_meses=nm,
                       inicio_actividades=inicio, tendencia=0.0, semilla=300 + n)
    base.escribir_meta(
        r, complejidad="baja",
        descripcion=f"Pyme de {rubro} que inició actividades el {inicio}: solo {nm} mes(es) de historia en todas las fuentes, sin otro defecto.",
        defectos=[{"tipo": "historia_corta", "fuente": "varias", "campo": "n_meses",
                   "detalle": f"{nm} mes(es) de datos en ERP, Payku, banco y SII; coherente con inicio_actividades={inicio}"}],
        esperado={"excepcion": None, "aviso": aviso,
                  "nota": f"historia legítima de {nm} mes(es): calificar con alerta de historia insuficiente, sin tratarla como error de datos"})
