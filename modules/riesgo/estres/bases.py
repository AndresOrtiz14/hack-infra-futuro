"""Las 10 pymes limpias y completas de la sección guardrail (datos/bases/B01..B10). Los agentes las copian con
base.copiar_base y les inyectan defectos.   python3 modules/riesgo/estres/bases.py"""
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import base  # noqa: E402

BASES = {
    "B01-almacen-chico": dict(rubro="almacen", ventas=3_500_000, monto_rel=1.0),
    "B02-almacen-grande": dict(rubro="almacen", ventas=60_000_000, monto_rel=0.8, cuota_rel=0.01),
    "B03-panaderia": dict(rubro="panaderia", ventas=7_000_000, cuota=180_000, monto_rel=1.2),
    "B04-ferreteria-chica": dict(rubro="ferreteria", ventas=6_000_000, monto_rel=1.0),
    "B05-ferreteria-grande": dict(rubro="ferreteria", ventas=120_000_000, cuota_rel=0.02, monto_rel=0.6),
    "B06-restaurante": dict(rubro="restaurante", ventas=12_000_000, cuota_rel=0.03, monto_rel=1.0),
    "B07-servicios-ti-chica": dict(rubro="servicios_ti", ventas=5_000_000, clientes=(0.5, 0.3, 0.2), monto_rel=1.0),
    "B08-servicios-ti-grande": dict(rubro="servicios_ti", ventas=80_000_000, clientes=(0.35, 0.25, 0.2, 0.2),
                                    monto_rel=0.8),
    "B09-construccion": dict(rubro="construccion", ventas=25_000_000, dias_cobro=60, cuota_rel=0.02, monto_rel=1.0),
    "B10-comercio-dscr-bajo": dict(rubro="comercio", ventas=9_000_000, cuota_rel=0.08, monto_rel=4.0, plazo=12),
}

if __name__ == "__main__":
    raiz = os.path.join(base.DATOS, "bases")
    if os.path.isdir(raiz):
        shutil.rmtree(raiz)
    for k, (nombre, perillas) in enumerate(BASES.items(), start=1):
        slug = nombre.split("-", 1)[1]
        base.generar_pyme(os.path.join(raiz, nombre), slug, 900 + k, **perillas)
    print(f"{len(BASES)} bases en {raiz}")
