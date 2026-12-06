import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G10", "e")

TODAS = ["DEC", "KYC", "ERP", "PK", "FA", "CR", "BA"]
MESES = ["2025-11", "2025-12"] + ["2026-%02d" % m for m in range(1, 12)]


def sin(*fs):
    return [x for x in TODAS if x not in fs]


def dec(r, **campos):
    base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].update(campos))


def d(tipo, fuente, campo, detalle):
    return {"tipo": tipo, "fuente": fuente, "campo": campo, "detalle": detalle}


def dup(lista, cada):
    out = []
    for i, x in enumerate(lista):
        out.append(x)
        if i % cada == 0:
            out.append(dict(x))
    return out


# 1: banco fuera de alcance + hueco ERP + monto texto + Payku duplicado (el banco ausente tapa el cruce con Payku)
r = base.copiar_base("B02", "G10", "e", 1, "banco-escondido-hueco-erp-pk-dup")
c = r["carpeta"]
base.recortar_meses(c, ["2026-03"], fuentes=["ERP"])
dec(r, monto_solicitado="48.000.000")
base.mutar(c, "PK", lambda x: x["crudo"].__setitem__("transacciones", dup(x["crudo"]["transacciones"], 3)))
base.escribir_meta(r, complejidad="alta", alcance=sin("BA"),
    descripcion="B02 con el banco fuera del alcance, 2026-03 borrado del ERP, monto '48.000.000' como texto y 1 de cada 3 transacciones Payku repetida.",
    defectos=[d("fuente_escondida", "BA", "alcance", "banco fuera del alcance consentido"),
              d("hueco_meses", "ERP", None, "falta 2026-03 en el ERP"),
              d("formato_monto", "DEC", "monto_solicitado", "monto '48.000.000' como texto con puntos"),
              d("duplicado", "PK", "transacciones[].id", "~33 % de transacciones repetidas con el mismo id")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "avisar banco no consentido (sin cruce de caja), el hueco del ERP y las ventas Payku infladas; monto 48 M o aviso, nunca 48 CLP"})

# 2: historia corta + Payku vacía + plazo cero + kyc texto "false" (con poca historia el hueco de Payku parece normal)
r = base.copiar_base("B05", "G10", "e", 2, "historia-corta-pk-vacia-plazo-cero")
c = r["carpeta"]
base.recortar_meses(c, MESES[:7])
base.poner_estado(c, "PK", "vacia", "sin registros", vaciar=True)
dec(r, plazo_meses=0)
base.mutar(c, "KYC", lambda x: x["crudo"].update(kyc_ok="false"))
base.escribir_meta(r, complejidad="alta",
    descripcion="B05 con solo 6 meses de historia (2026-06..2026-11), Payku vacía, plazo 0 y kyc_ok como el texto 'false'.",
    defectos=[d("historia_corta", "varias", None, "solo 6 meses de historia en todas las fuentes"),
              d("fuente_vacia", "PK", None, "Payku conectada pero sin transacciones"),
              d("valor_imposible", "DEC", "plazo_meses", "plazo de 0 meses"),
              d("tipo_invalido", "KYC", "kyc_ok", "kyc_ok llega como el texto 'false' (que en Python es truthy)")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "no calificar: plazo 0 imposible y KYC en 'false' texto no debe leerse como aprobado; además historia corta y Payku vacía"})

# 3: ERP fallido (tapa su hueco) + hueco en banco + monto en UF texto + Croma vacía
r = base.copiar_base("B09", "G10", "e", 3, "erp-fallido-hueco-banco-monto-uf")
c = r["carpeta"]
base.poner_estado(c, "ERP", "fallida", "timeout")
base.recortar_meses(c, ["2026-08", "2026-09"], fuentes=["BA"])
dec(r, monto_solicitado="1.200 UF")
base.poner_estado(c, "CR", "vacia", "sin registros", vaciar=True)
base.escribir_meta(r, complejidad="alta",
    descripcion="B09 con el ERP fallido (timeout), 2026-08 y 2026-09 borrados del banco, monto '1.200 UF' y Croma vacía.",
    defectos=[d("fuente_fallida", "ERP", None, "ERP fallida por timeout"),
              d("hueco_meses", "BA", None, "faltan 2026-08 y 2026-09 en el banco"),
              d("moneda", "DEC", "monto_solicitado", "monto en UF como texto '1.200 UF'"),
              d("fuente_vacia", "CR", None, "Croma sin búsquedas: no se puede decir 'sin sentencias'")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin ERP y con banco incompleto no hay base de caja; monto en UF no es CLP y no debe leerse como 1.200 CLP; Croma vacía no es 'limpia'"})

# 4: consentimiento vencido/sin Payku ni FA + DEC sin monto + banco duplicado + fecha mala en ERP + deuda negativa
r = base.copiar_base("B10", "G10", "e", 4, "sin-pk-fa-sin-monto-banco-dup-deuda-neg")
c = r["carpeta"]
base.mutar(c, "DEC", lambda x: x["crudo"].pop("monto_solicitado", None) and None)
dec(r, deuda_financiera=-3_000_000)
base.mutar(c, "BA", lambda x: x["crudo"].__setitem__("movimientos", dup(x["crudo"]["movimientos"], 4)))


def fecha_mala(x):
    for k, m in enumerate(x["crudo"].get("movimientos", [])):
        if k % 5 == 0 and isinstance(m.get("fecha"), str):
            m["fecha"] = m["fecha"][8:10] + "/" + m["fecha"][5:7] + "/" + m["fecha"][:4]
base.mutar(c, "ERP", fecha_mala)
base.escribir_meta(r, complejidad="alta", alcance=sin("PK", "FA"),
    descripcion="B10 (DSCR bajo legítimo) con Payku y FA fuera del alcance, sin monto solicitado, deuda negativa, 1 de cada 4 movimientos del banco repetido y 1 de cada 5 movimientos ERP con fecha DD/MM/AAAA.",
    defectos=[d("fuente_escondida", "varias", "alcance", "Payku y FA fuera del alcance consentido"),
              d("sin_monto", "DEC", "monto_solicitado", "la declaración no trae monto"),
              d("monto_cero_o_negativo", "DEC", "deuda_financiera", "deuda financiera negativa"),
              d("duplicado", "BA", "movimientos", "~25 % de movimientos repetidos"),
              d("formato_fecha", "ERP", "movimientos[].fecha", "~20 % de fechas como DD/MM/AAAA")],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin monto no hay DSCR; deuda negativa imposible; avisar fuentes no consentidas, doble conteo del banco y fechas mal formadas (no perderlas en silencio)"})

# 5: referencia propia: todo en regla salvo 5 defectos que se enmascaran (cuota declarada 0 con banco que muestra cuota, destino raro,
#    Croma ausente, FA fallida, historia corta parcial solo en PK)
ref = base.nueva_referencia("G10", "e", 6, "referencia-servicios-ti", rubro="servicios_ti", ventas=15_000_000,
                            cuota_rel=0.05, monto_rel=1.0, semilla=77)
r = base.copiar_referencia(ref, 5, "cuota-cero-croma-fa-pk-corta-destino")
c = r["carpeta"]
dec(r, cuotas_vigentes_mes=0, destino_fondos="otro_destino_no_listado")
base.borrar_fuente(c, "CR")
base.poner_estado(c, "FA", "fallida", "HTTP 503")
base.recortar_meses(c, MESES[:8], fuentes=["PK"])
base.escribir_meta(r, complejidad="alta",
    descripcion="Pyme servicios TI con cuota vigente real en ERP y banco; DEC dice cuotas_vigentes_mes 0 y destino desconocido, sin Croma, FA fallida y Payku con solo 5 meses.",
    defectos=[d("identidad_inconsistente", "DEC", "cuotas_vigentes_mes", "declara 0 cuotas pero ERP y banco muestran cuota mensual"),
              d("valor_implausible", "DEC", "destino_fondos", "destino fuera del catálogo"),
              d("fuente_ausente", "CR", None, "borrar_fuente: Croma sin_fixture"),
              d("fuente_fallida", "FA", None, "FA con HTTP 503: sin socios ni deuda TGR"),
              d("historia_corta", "PK", None, "Payku con solo 5 meses (2026-07..2026-11)")],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "calificar con alerta: cuota oculta detectable en banco vs DEC, y fuentes faltantes/cortas enumeradas; ninguna debe tapar a otra"})
