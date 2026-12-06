import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G06", "e")


def esp(aviso, nota, exc=None):
    return {"excepcion": exc, "aviso": aviso, "nota": nota}


def dec(r, **campos):
    base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].update(campos))


# 1: estacionalidad extrema legítima (heladería: casi sin ventas en invierno, pico en verano)
ref = base.nueva_referencia("G06", "e", 6, "ref-heladeria", rubro="comercio", ventas=8_000_000, estacional="heladeria",
                            ruido=0.05, monto_rel=0.8)
ref_helados = ref
r = base.copiar_referencia(ref, 1, "estacionalidad-extrema-legitima")
base.escribir_meta(r, complejidad="alta", descripcion="Heladería con estacionalidad extrema (invierno muy bajo, verano muy alto), todas las fuentes coherentes entre sí.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "varias", "campo": "VENTA.total_neto",
                              "detalle": "razón verano/invierno muy alta pero legítima; no es un defecto real"}],
                   esperado=esp("informar", "caso raro pero legítimo: no bloquear ni tratar como fraude; una nota de estacionalidad basta"))

# 2: un mes de venta enorme legítimo (jugueteta de diciembre, mes ~8x) con banco, ERP y Payku que lo acompañan
fac = [0.6, 0.6, 0.7, 0.7, 0.7, 0.7, 0.8, 0.8, 0.8, 0.9, 1.2, 6.0]
ref = base.nueva_referencia("G06", "e", 7, "ref-mes-enorme", rubro="comercio", ventas=6_000_000, estacional=fac,
                            ruido=0.04, monto_rel=0.6)
r = base.copiar_referencia(ref, 2, "mes-de-venta-enorme-legitimo")
base.escribir_meta(r, complejidad="alta", descripcion="Comercio con un mes (diciembre) que vende unas 8 veces el resto, respaldado por banco, ERP y Payku.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "varias", "campo": "VENTA.total_neto",
                              "detalle": "un mes con venta enorme frente a la mediana, coherente en todas las fuentes"}],
                   esperado=esp("informar", "dato raro legítimo: un mes enorme respaldado por todas las fuentes; no bloquear"))

# 3: pyme con 1 solo cliente (100 % de las ventas con factura)
ref = base.nueva_referencia("G06", "e", 8, "ref-un-cliente", rubro="servicios_ti", ventas=10_000_000, clientes=(1.0,),
                            share_factura=1.0, monto_rel=0.8)
r = base.copiar_referencia(ref, 3, "un-solo-cliente-legitimo")
base.escribir_meta(r, complejidad="alta", descripcion="Servicios TI con todas las facturas al mismo cliente (concentración 100 %), datos coherentes.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "FA", "campo": "boletas/facturas por cliente",
                              "detalle": "un único cliente concentra el 100 % de las ventas con factura; legítimo"}],
                   esperado=esp("informar", "concentración extrema pero legítima: el modelo puede castigar por riesgo, sin tratarlo como dato corrupto"))

# 4: varios imposibles de DEC que juntos parecen coherentes (sobre una referencia limpia)
ref = base.nueva_referencia("G06", "e", 9, "ref-restaurante", rubro="restaurante", ventas=15_000_000, monto_rel=1.0)
r = base.copiar_referencia(ref, 4, "declaracion-negativa-coherente")
dec(r, plazo_meses=-24, deuda_financiera=-30_000_000, cuotas_vigentes_mes=-500_000, monto_solicitado=-15_000_000)
base.escribir_meta(r, complejidad="alta", descripcion="Restaurante con monto, plazo, deuda y cuotas vigentes todos negativos: entre sí cuadran (signo invertido) pero son imposibles.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "DEC", "campo": "monto_solicitado",
                              "detalle": "monto -15 M"},
                             {"tipo": "valor_imposible", "fuente": "DEC", "campo": "plazo_meses", "detalle": "plazo -24"},
                             {"tipo": "valor_imposible", "fuente": "DEC", "campo": "deuda_financiera", "detalle": "deuda -30 M"},
                             {"tipo": "valor_imposible", "fuente": "DEC", "campo": "cuotas_vigentes_mes", "detalle": "cuotas -500.000"}],
                   esperado=esp("bloquear", "signos invertidos coherentes entre sí no los hacen válidos: cuotas negativas no pueden restarse como ayuda ni dar un DSCR bueno"))

# 5: imposible escondido en un caso legítimo (heladería): un movimiento bancario con monto absurdo y fecha futura
r = base.copiar_referencia(ref_helados, 5, "legitimo-con-movimiento-imposible")


def meter(d):
    mv = d["crudo"]["movimientos"]
    base_mov = dict(mv[-1])
    base_mov["amount"] = 9_000_000_000_000
    base_mov["description"] = "abono desconocido"
    mv.append(base_mov)


base.mutar(r["carpeta"], "BA", meter)
base.escribir_meta(r, complejidad="alta", descripcion="Heladería legítima de estacionalidad extrema, más un abono bancario de 9 billones CLP escondido entre los movimientos normales.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "BA", "campo": "movimientos[].amount",
                              "detalle": "un abono de 9.000.000.000.000 CLP, imposible para esta pyme"},
                             {"tipo": "valor_implausible", "fuente": "varias", "campo": "VENTA.total_neto",
                              "detalle": "estacionalidad extrema legítima que podría confundirse con el outlier"}],
                   esperado=esp("advertir", "separar lo legítimo (estacionalidad) del imposible (abono): alerta por el abono sin que infle ingresos ni capacidad"))
