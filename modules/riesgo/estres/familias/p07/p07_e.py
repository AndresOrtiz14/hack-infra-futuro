import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P07", "e")

# Rubros con cuota pesada y caja justa (DSCR real cerca de 1,1); futuro neutro salvo el gemelo.
RUB = [
    (1, "restaurante", "restaurante", 18_000_000, 0.11, 0.30),
    (2, "construccion", "construccion", 60_000_000, 0.10, 0.25),
    (3, "servicios-ti", "servicios_ti", 25_000_000, 0.22, 0.30),
    (4, "almacen", "almacen", 8_000_000, 0.045, 0.10),
]
for n, slug, rubro, v, c, s in RUB:
    cp = str(round(c*100, 1)).replace('.', ',')
    r = base.nuevo_set("P07", "e", n, f"{slug}-dscr-justo", semilla=7500 + n, rubro=rubro, ventas=v,
                       cuota_rel=c, monto_rel=1.2, saldo_rel=s, futuro={"tendencia": 0.0})
    base.escribir_meta(r, complejidad="alta",
        descripcion=f"{rubro} de {v // 1_000_000} M mensuales con cuota {cp} % de ventas, monto 1,2 meses y caja {s} mes: DSCR real cercano a 1,1 con caja justa.",
        fenomenos=["rubro", "DSCR real cercano a 1,1", "caja justa"],
        senales_esperadas=[], gemelo=None)

# 5 gemelo del almacén: misma semilla, solo cambia el futuro (recesión de 4 meses)
r = base.nuevo_set("P07", "e", 5, "almacen-dscr-justo-recesion", semilla=7504, rubro="almacen", ventas=8_000_000,
                   cuota_rel=0.045, monto_rel=1.2, saldo_rel=0.10,
                   futuro={"tendencia": 0.0, "recesion": {"inicio": 2, "meses": 6, "caida": 0.5}})
base.escribir_meta(r, complejidad="alta",
    descripcion="Almacén igual al set 4 (misma semilla y perillas) pero con una recesión futura de 6 meses con caída de 50 %, que el expediente no muestra.",
    fenomenos=["rubro", "recesión futura invisible", "caja justa"],
    senales_esperadas=[],
    gemelo={"de": "P07-e4", "factor": "recesión futura", "mas_riesgoso": "P07-e5"})
