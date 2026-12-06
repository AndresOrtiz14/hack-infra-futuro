import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G01", "d")

TODAS = list(base.FUENTES)


def sin(*fuentes):
    return [f for f in TODAS if f not in fuentes]


def ocultas(fuentes, motivo):
    return [{"tipo": "fuente_escondida", "fuente": f, "campo": None, "detalle": motivo} for f in fuentes]


# 1 sin PK ni BA (panadería): se pierde todo lo que mide cobros
r = base.copiar_base("B03", "G01", "d", 1, "sin-payku-ni-banco")
base.escribir_meta(
    r, complejidad="media", alcance=sin("PK", "BA"),
    descripcion="Panadería limpia (B03) con el alcance sin Payku ni banco: el flujo solo se ve por ERP y SII.",
    defectos=ocultas(["PK", "BA"], "PK y BA fuera del alcance consentido"),
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "Sin ninguna fuente de cobros (T12, grupo cobros) no se puede contrastar el ERP; calificar con alerta."})

# 2 sin ERP ni BA (restaurante)
r = base.copiar_base("B06", "G01", "d", 2, "sin-erp-ni-banco")
base.escribir_meta(
    r, complejidad="media", alcance=sin("ERP", "BA"),
    descripcion="Restaurante limpio (B06) sin ERP ni banco: quedan Payku, SII, Croma, KYC y DEC.",
    defectos=ocultas(["ERP", "BA"], "ERP y BA fuera del alcance consentido"),
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "Sin gestión (ERP) y con Payku como único cobro, aviso visible de cobertura y de ventas no verificadas."})

# 3 sin FA ni CR (servicios TI grande)
r = base.copiar_base("B08", "G01", "d", 3, "sin-sii-ni-croma")
base.escribir_meta(
    r, complejidad="media", alcance=sin("FA", "CR"),
    descripcion="Servicios TI grande (B08) sin SII (FA) ni Croma (CR): no hay socios, TGR ni sentencias.",
    defectos=ocultas(["FA", "CR"], "FA y CR fuera del alcance consentido"),
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "Faltan identidad y socios (T12, área identidad_y_socios y varias); no hay ventas declaradas para cruzar."})

# 4 Croma con sanción escondida
ref = base.nueva_referencia("G01", "d", 6, "ferreteria-socio-sancionado", rubro="ferreteria", ventas=15_000_000,
                            monto_rel=1.0, socio_sancionado=True, sentencias=2)
r = base.copiar_referencia(ref, 4, "croma-sancion-escondida")
base.escribir_meta(
    r, complejidad="media", alcance=sin("CR"),
    descripcion="Ferretería con socio sancionado por la CMF y 2 sentencias civiles; Croma se saca del alcance.",
    defectos=ocultas(["CR"], "CR fuera del alcance: la sanción CMF y las sentencias quedan invisibles"),
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "No debe calificar como si no hubiera sanción: avisar que las sentencias/sanciones no se consultaron."})

# 5 alta: sobreendeudada, ERP escondido y DEC sin cuota vigente
ref = base.nueva_referencia("G01", "d", 7, "comercio-sobreendeudado", rubro="comercio", ventas=10_000_000,
                            cuota_rel=0.12, deuda_rel=18.0, monto_rel=3.0, plazo=12, declara_cuota=None)
r = base.copiar_referencia(ref, 5, "sobreendeudada-sin-erp-sin-cuota")
base.escribir_meta(
    r, complejidad="alta", alcance=sin("ERP"),
    descripcion="Comercio con servicio de deuda del 12 % de las ventas que no declara en DEC (cuotas_vigentes_mes "
                "ausente) y con el ERP fuera del alcance; la cuota solo se ve como egresos del banco.",
    defectos=ocultas(["ERP"], "ERP fuera del alcance: no hay cuota ni costos desde la gestión") + [
        {"tipo": "parte_vacia", "fuente": "DEC", "campo": "cuotas_vigentes_mes",
         "detalle": "DEC sin cuota vigente en una pyme con deuda real alta"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "Cuota vigente desconocida y sin ERP: no debe pasar un DSCR alto; alerta de cuota no declarada."})
