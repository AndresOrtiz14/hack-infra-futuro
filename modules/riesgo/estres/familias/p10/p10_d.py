import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P10", "d")

def mk(n, slug, comp, desc, fen, senales, gemelo=None, **p):
    r = base.nuevo_set("P10", "d", n, slug, **p)
    base.escribir_meta(r, complejidad=comp, descripcion=desc, fenomenos=fen, senales_esperadas=senales, gemelo=gemelo)

# Trío (escalera de caja inicial): mismo negocio y deuda; solo cambia el saldo de la cuenta.
T = dict(semilla=1301, rubro="ferreteria", ventas=8_000_000, cuota=1_300_000, monto=10_000_000)
mk(1, "ferreteria-caja-minima", "media", "Ferretería de 8 M/mes con cuota vigente de 1,3 M, pide 10 M y tiene 0,4 M en el banco.",
   ["caja inicial mínima"], [], saldo_banco=400_000, **T)
mk(2, "ferreteria-caja-media", "media", "Igual a d1 (semilla 1301) salvo saldo de 4 M.",
   ["caja inicial media"], [],
   gemelo={"de": "P10-d1", "factor": "caja inicial (0,4 M vs 4 M)", "mas_riesgoso": "P10-d1"},
   saldo_banco=4_000_000, **T)
mk(3, "ferreteria-caja-holgada", "media", "Igual a d1 (semilla 1301) salvo saldo de 16 M.",
   ["caja inicial holgada"], [],
   gemelo={"de": "P10-d2", "factor": "caja inicial (4 M vs 16 M)", "mas_riesgoso": "P10-d2"},
   saldo_banco=16_000_000, **T)

# Par de tendencia futura: mismo pasado (semilla 1304); solo el futuro real cambia.
F = dict(semilla=1304, rubro="restaurante", ventas=12_000_000, cuota=1_500_000, monto=14_000_000, saldo_banco=4_000_000)
mk(4, "restaurante-futuro-estable", "media", "Restaurante de 12 M/mes con cuota de 1,5 M que pide 14 M; su futuro real es plano.",
   ["futuro estable"], [], futuro={"tendencia": 0.0}, **F)
mk(5, "restaurante-futuro-en-caida", "alta",
   "Igual a d4 (semilla 1304) en el pasado, pero el futuro real trae caída de ventas y una recesión de 5 meses que el historial no muestra.",
   ["futuro en caída invisible en el pasado", "recesión posterior al corte"], [],
   gemelo={"de": "P10-d4", "factor": "tendencia futura (plana vs -30 % con recesión)", "mas_riesgoso": "P10-d5"},
   futuro={"tendencia": -0.3, "recesion": {"inicio": 2, "meses": 5, "caida": 0.4}}, **F)
