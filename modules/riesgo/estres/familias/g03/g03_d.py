import os, sys, copy
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G03", "d")

CAMPOS = ("created_at", "fecha", "post_date", "transaction_date", "fecha_documento", "deposit_date")


def _mover(x, a):
    """Cambia el mes (AAAA-MM) de los campos de fecha de la fila x a `a`."""
    for k in CAMPOS:
        if isinstance(x.get(k), str) and len(x[k]) >= 7:
            x[k] = a + x[k][7:]
    return x


def _mes(x):
    return base._fechas_de("", x)


def correr_mes(c, fuente, listas, de, a, copiar=False):
    """Mueve (o copia) las filas del mes `de` al mes `a` en las listas dadas del crudo."""
    def fn(d):
        cr = d.get("crudo") or {}
        for k in listas:
            filas = cr.get(k, [])
            sel = [x for x in filas if _mes(x) == de]
            if copiar:
                filas.extend(_mover(copy.deepcopy(x), a) for x in sel)
            else:
                for x in sel:
                    _mover(x, a)
    base.mutar(c, fuente, fn)


# 1. B03: el último mes (nov-2026) de PK y ERP queda fechado en dic-2026, después del corte
r = base.copiar_base("B03", "G03", "d", 1, "ultimo-mes-fechado-en-diciembre")
c = r["carpeta"]
correr_mes(c, "PK", ["transacciones", "conciliaciones"], "2026-11", "2026-12")
correr_mes(c, "ERP", ["documentos", "pagos", "movimientos"], "2026-11", "2026-12")
base.escribir_meta(r, complejidad="media",
    descripcion="Panadería limpia donde todas las filas de nov-2026 de Payku y del ERP llevan fecha de dic-2026 (posterior al corte); el banco y el SII siguen en nov-2026.",
    defectos=[{"tipo": "fecha_fuera_de_corte", "fuente": "PK", "campo": "created_at", "detalle": "transacciones y conciliaciones de nov-2026 fechadas en 2026-12"},
              {"tipo": "fecha_fuera_de_corte", "fuente": "ERP", "campo": "fecha", "detalle": "documentos, pagos y movimientos de nov-2026 fechados en 2026-12"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "fechas futuras respecto del corte: no deben contarse como último mes ni inflar el flujo; avisar que hay datos posteriores al corte"})

# 2. B04: filas de 2024-03 en PK, ERP y BA, anteriores a la ventana de 13 meses (copias del mes más antiguo)
r = base.copiar_base("B04", "G03", "d", 2, "meses-anteriores-a-la-ventana")
c = r["carpeta"]
correr_mes(c, "PK", ["transacciones", "conciliaciones"], "2025-11", "2024-03", copiar=True)
correr_mes(c, "ERP", ["documentos", "pagos", "movimientos"], "2025-11", "2024-03", copiar=True)
correr_mes(c, "BA", ["movimientos"], "2025-11", "2024-03", copiar=True)
base.escribir_meta(r, complejidad="media",
    descripcion="Ferretería limpia con filas extra de mar-2024 (una copia del mes más antiguo) en Payku, ERP y banco: 20 meses antes de la ventana de 13 meses y un hueco de un año entre medias.",
    defectos=[{"tipo": "ventana_desalineada", "fuente": "varias", "campo": "fecha", "detalle": "filas de 2024-03 en PK, ERP y BA, fuera de la ventana de 13 meses y separadas por un hueco de 2024-04 a 2025-10; el SII no las tiene"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "las filas anteriores a la ventana se descartan o se avisan; no deben crear una historia de 'ventas en caída' ni meses sin ventas falsos"})

# 3. B06: pagos y movimientos del ERP con fechas de 2027 (futuro lejano) y sin hueco de ventana
r = base.copiar_base("B06", "G03", "d", 3, "erp-con-fechas-de-2027")
c = r["carpeta"]
correr_mes(c, "ERP", ["pagos", "movimientos"], "2026-10", "2027-03")
correr_mes(c, "ERP", ["pagos", "movimientos"], "2026-11", "2027-04")
base.escribir_meta(r, complejidad="media",
    descripcion="Restaurante limpio donde los pagos y movimientos del ERP de oct y nov-2026 llevan fechas de mar y abr-2027; los documentos y las demás fuentes están bien.",
    defectos=[{"tipo": "fecha_fuera_de_corte", "fuente": "ERP", "campo": "fecha", "detalle": "pagos y movimientos de 2026-10 pasan a 2027-03 y los de 2026-11 a 2027-04"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "el ERP pierde la caja de los dos últimos meses (quedan en el futuro) y se descuadra del banco: avisar fechas posteriores al corte"})

# 4. B08: ERP solo con los últimos 6 meses, PK con inicio tardío y filas de dic-2026 en el banco
r = base.copiar_base("B08", "G03", "d", 4, "erp-corto-pk-tardio-y-banco-futuro")
c = r["carpeta"]
base.recortar_meses(c, ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05"], fuentes=["ERP"])
base.recortar_meses(c, ["2025-11", "2025-12", "2026-01"], fuentes=["PK"])
correr_mes(c, "BA", ["movimientos"], "2026-11", "2026-12", copiar=True)
base.escribir_meta(r, complejidad="media",
    descripcion="Empresa de servicios TI limpia: el ERP solo conserva jun a nov-2026 (6 meses), Payku empieza en feb-2026 (10 meses), y el banco trae además copias de nov-2026 fechadas en dic-2026.",
    defectos=[{"tipo": "ventana_desalineada", "fuente": "ERP", "campo": "fecha", "detalle": "ERP desde 2026-06 (6 meses) contra 13 meses del SII y banco"},
              {"tipo": "ventana_desalineada", "fuente": "PK", "campo": "created_at", "detalle": "Payku desde 2026-02 (10 meses)"},
              {"tipo": "fecha_fuera_de_corte", "fuente": "BA", "campo": "post_date", "detalle": "copias de los movimientos de nov-2026 con fecha 2026-12"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "ventanas distintas por fuente y movimientos del banco posteriores al corte; no deben tratarse como caída de ventas ni duplicar el último mes"})

# 5 (alta). B09: ventanas desalineadas en las 4 fuentes de flujo (ERP, PK, BA, FA) más fecha fuera de corte
r = base.copiar_base("B09", "G03", "d", 5, "cuatro-ventanas-desalineadas")
c = r["carpeta"]
base.recortar_meses(c, ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03"], fuentes=["ERP"])
base.recortar_meses(c, ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"], fuentes=["PK"])
base.recortar_meses(c, ["2026-09", "2026-10", "2026-11"], fuentes=["BA"])
base.recortar_meses(c, ["2025-11", "2025-12", "2026-10"], fuentes=["FA"])
correr_mes(c, "PK", ["transacciones", "conciliaciones"], "2026-11", "2026-12")
base.escribir_meta(r, complejidad="alta",
    descripcion="Constructora limpia con las cuatro fuentes de flujo en ventanas distintas: ERP desde abr-2026 (8 meses), Payku desde ago-2026 (4 meses, con nov fechado en dic-2026), banco hasta ago-2026 (se corta 3 meses antes) y SII sin nov y dic-2025 ni oct-2026.",
    defectos=[{"tipo": "ventana_desalineada", "fuente": "ERP", "campo": "fecha", "detalle": "ERP desde 2026-04 (8 meses)"},
              {"tipo": "ventana_desalineada", "fuente": "PK", "campo": "created_at", "detalle": "Payku desde 2026-08 (4 meses)"},
              {"tipo": "ventana_desalineada", "fuente": "BA", "campo": "post_date", "detalle": "banco termina en 2026-08: faltan sep, oct y nov-2026"},
              {"tipo": "hueco_meses", "fuente": "FA", "campo": "periodo", "detalle": "SII sin 2025-11, 2025-12 y 2026-10"},
              {"tipo": "fecha_fuera_de_corte", "fuente": "PK", "campo": "created_at", "detalle": "nov-2026 de Payku fechado en 2026-12"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "las fuentes no cubren los mismos meses: no se pueden cruzar ventas, banco y Payku sin alinear; avisar ventanas distintas, hueco del SII y fechas posteriores al corte"})
