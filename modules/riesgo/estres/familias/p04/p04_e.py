import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("P04", "e")

# La perilla `destino` choca con el primer argumento de generar_pyme (destino = carpeta) al pasar por nuevo_set.
# Sin tocar base.py: se la pasa como `destino_fondos` y estos envoltorios la inyectan en las perillas ya resueltas.
_gen, _res, _fondos = base.generar_pyme, base._resolver, ["capital_de_trabajo"]
def _gen_destino(carpeta, slug, indice_, **p):
    _fondos[0] = p.pop("destino_fondos", "capital_de_trabajo")
    return _gen(carpeta, slug, indice_, **p)
def _res_destino(p):
    out = _res(p)
    out["destino"] = _fondos[0]
    return out
base.generar_pyme, base._resolver = _gen_destino, _res_destino

# 1 refinanciar con apalancamiento alto: la deuda declarada se paga, pero hay otra oculta y la caja es corta
r = base.nuevo_set("P04", "e", 1, "refinancia-con-oculta", semilla=4501, rubro="ferreteria",
                   ventas=14_000_000, cuota_rel=0.14, deuda_rel=14, destino_fondos="refinanciar", monto_rel=1.6, plazo=36,
                   saldo_rel=0.25, banco_extra=[{"tipo": "cuota_oculta", "monto": 2_100_000, "mes": "2026-01",
                                                  "glosa": "cuota credito consumo", "en_erp": False}],
                   futuro={"tendencia": -0.12, "volatilidad": 1.3})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Ferretería apalancada (cuota declarada 14 % y deuda de 14 ventas) que refinancia, pero además paga en el banco una cuota oculta de 2,1 M que el ERP no ve; caja corta y ventas en baja.",
                   fenomenos=["refinanciar con apalancamiento alto", "cuota oculta solo en banco", "deuda nueva sobre deuda no declarada"],
                   senales_esperadas=["T1", "no_cubre_cuota"], gemelo=None)

# 2 y 3 gemelos: misma pyme apalancada, con y sin deuda oculta
for n, slug, oculta in ((2, "apalancada-sin-oculta", False), (3, "apalancada-con-oculta", True)):
    extra = [{"tipo": "cuota_oculta", "monto": 3_200_000, "mes": "2026-02", "glosa": "cuota prestamo",
              "en_erp": True, "concepto_erp": "gastos varios"}] if oculta else []
    r = base.nuevo_set("P04", "e", n, slug, semilla=4502, rubro="servicios_ti",
                       ventas=11_000_000, cuota_rel=0.12, deuda_rel=12, destino_fondos="refinanciar", monto_rel=1.3, plazo=36,
                       saldo_rel=0.3, banco_extra=extra, futuro={"tendencia": -0.05})
    base.escribir_meta(r, complejidad="alta",
                       descripcion=f"Servicios TI apalancada que refinancia {'y esconde una cuota de 3,2 M en gastos varios del ERP' if oculta else 'con toda su deuda declarada'}; economía idéntica salvo la deuda oculta.",
                       fenomenos=["refinanciar con apalancamiento alto"] + (["cuota oculta como gasto operativo"] if oculta else []),
                       senales_esperadas=["T1", "no_cubre_cuota"] if oculta else ["no_cubre_cuota"],
                       gemelo=None if n == 2 else {"de": "P04-e2", "factor": "deuda oculta", "mas_riesgoso": "P04-e3"})

# 4 desembolsos recientes + cuota oculta + factoring: tres deudas a la vez, flujo bajo la cuota
r = base.nuevo_set("P04", "e", 4, "tres-deudas-ocultas", semilla=4504, rubro="construccion",
                   ventas=20_000_000, cuota_rel=0.08, declara_cuota=0.5, deuda_rel=8, destino_fondos="refinanciar", monto_rel=1.4,
                   plazo=30, saldo_rel=0.1, cedido=0.15,
                   banco_extra=[{"tipo": "cuota_oculta", "monto": 2_800_000, "mes": "2026-03", "glosa": "cuota leasing",
                                 "en_erp": False},
                                {"tipo": "desembolso", "monto": 25_000_000, "mes": "2026-09", "glosa": "abono proveedor",
                                 "en_erp": False}],
                   futuro={"tendencia": -0.15, "recesion": {"inicio": 3, "meses": 4, "caida": 0.2}})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Constructora que refinancia con la cuota declarada a la mitad, factoring de 15 % de las ventas, cuota de leasing solo en banco y un desembolso reciente de 25 M; recesión por delante.",
                   fenomenos=["varias deudas ocultas a la vez", "factoring", "desembolso reciente disfrazado", "subdeclaración de cuota"],
                   senales_esperadas=["T1", "no_cubre_cuota"], gemelo=None)

# 5 refinanciar apalancada pero con flujo robusto y una deuda oculta chica: no debe sobrecastigarse
r = base.nuevo_set("P04", "e", 5, "apalancada-robusta-oculta-chica", semilla=4505, rubro="restaurante",
                   ventas=16_000_000, cuota_rel=0.10, deuda_rel=10, destino_fondos="refinanciar", monto_rel=1.2, plazo=36,
                   saldo_rel=1.0, garantia={"valor": 120_000_000, "tipo": "hipoteca"},
                   banco_extra=[{"tipo": "cuota_oculta", "monto": 300_000, "mes": "2026-01", "glosa": "cuota tarjeta empresa",
                                 "en_erp": False}],
                   futuro={"tendencia": 0.05})
base.escribir_meta(r, complejidad="alta",
                   descripcion="Restaurante con deuda de 10 ventas que refinancia con garantía hipotecaria, caja holgada y una cuota oculta chica (0,3 M) que no cambia la capacidad real.",
                   fenomenos=["refinanciar con apalancamiento alto", "cuota oculta chica", "garantía real"],
                   senales_esperadas=["T1"], gemelo=None)
