import copy, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G03", "e")

MESES = [f"2025-{m:02d}" for m in (11, 12)] + [f"2026-{m:02d}" for m in range(1, 12)]  # 13 meses hasta nov-2026


def meses_de(nm):
    return MESES[-nm:]


def _cambia(s, mes):
    """Reemplaza AAAA-MM al inicio de una fecha (texto)."""
    return mes + s[7:] if isinstance(s, str) and len(s) >= 7 else s


def futuro(c, fuentes, mes_origen, mes_nuevo, solo_copia=True):
    """Copia (o mueve) los registros de mes_origen a mes_nuevo (fuera del corte dic-2026) en PK/ERP/BA."""
    for f in fuentes:
        d = base.leer(c, f)
        cr = d["crudo"]
        if f == "PK":
            nuevos = []
            for t in cr["transacciones"]:
                if str(t["created_at"])[:7] == mes_origen:
                    u = copy.deepcopy(t)
                    u["id"] = "F" + str(t["id"])
                    u["created_at"] = _cambia(t["created_at"], mes_nuevo)
                    if u.get("payment", {}).get("deposit_date"):
                        u["payment"]["deposit_date"] = _cambia(u["payment"]["deposit_date"], mes_nuevo)
                    nuevos.append(u)
            if not solo_copia:
                cr["transacciones"] = [t for t in cr["transacciones"] if str(t["created_at"])[:7] != mes_origen]
            cr["transacciones"] += nuevos
        elif f == "ERP":
            for k in ("documentos", "pagos", "movimientos"):
                nuevos = []
                for x in cr.get(k, []):
                    if str(x.get("fecha", ""))[:7] == mes_origen:
                        u = copy.deepcopy(x)
                        u["fecha"] = _cambia(x["fecha"], mes_nuevo)
                        if k == "documentos":
                            u["id"] = "F" + str(x["id"])
                            u["numero_fiscal"] = "F" + str(x.get("numero_fiscal"))
                        nuevos.append(u)
                cr[k] += nuevos
        elif f == "BA":
            nuevos = []
            for x in cr["movimientos"]:
                if str(x["post_date"])[:7] == mes_origen:
                    u = copy.deepcopy(x)
                    u["id"] = "F" + str(x["id"])
                    u["post_date"] = _cambia(x["post_date"], mes_nuevo)
                    u["transaction_date"] = _cambia(x["transaction_date"], mes_nuevo)
                    nuevos.append(u)
            cr["movimientos"] += nuevos
        base.escribir(c, f, d)


def antes(c, mes_origen, mes_nuevo):
    """Copia registros de ERP de mes_origen a un mes anterior a la ventana."""
    futuro(c, ["ERP"], mes_origen, mes_nuevo)


def solo_ultimo_mes(c, f):
    base.recortar_meses(c, MESES[:-1], fuentes=[f])


def meta(r, desc, defectos, aviso, nota):
    base.escribir_meta(r, complejidad="alta", descripcion=desc, defectos=defectos,
                       esperado={"excepcion": None, "aviso": aviso, "nota": nota})


# ---- e1: historia corta (6 m) + hueco de 1 mes en las 4 fuentes + registros dic-2026 en PK y ERP
r = base.nuevo_set("G03", "e", 1, "corta-con-hueco-y-futuro", rubro="restaurante", ventas=10_000_000, n_meses=6,
                   inicio_actividades="2026-06-01", tendencia=0.0, semilla=351)
c = r["carpeta"]
base.recortar_meses(c, ["2026-09"])
futuro(c, ["PK", "ERP"], "2026-11", "2026-12")
meta(r, "Restaurante con 6 meses de historia (jun-nov 2026), sin septiembre en ERP, Payku, banco y SII, y con "
        "transacciones y documentos fechados en diciembre 2026 (después del corte) en Payku y ERP.",
     [{"tipo": "historia_corta", "fuente": "varias", "campo": "n_meses", "detalle": "6 meses desde inicio de actividades jun-2026"},
      {"tipo": "hueco_meses", "fuente": "varias", "campo": "2026-09", "detalle": "falta sep-2026 en ERP, PK, BA y FA: quedan 5 meses con dato y un hueco interno"},
      {"tipo": "fecha_fuera_de_corte", "fuente": "varias", "campo": "created_at/fecha", "detalle": "copias del mes nov-2026 fechadas dic-2026 en PK y ERP"}],
     "advertir", "calificar con alerta: historia corta, hueco en el medio y registros posteriores al corte que no deben contar")

# ---- e2: 13 meses, PK solo con el último mes, ERP con hueco de 3 meses y BA con hueco de 2
r = base.copiar_base("B06", "G03", "e", 2, "pk-ultimo-mes-y-huecos-distintos")
c = r["carpeta"]
solo_ultimo_mes(c, "PK")
base.recortar_meses(c, ["2026-03", "2026-04", "2026-05"], fuentes=["ERP"])
base.recortar_meses(c, ["2026-07", "2026-08"], fuentes=["BA"])
meta(r, "Restaurante con 13 meses de historia pero ventanas distintas por fuente: Payku solo trae nov-2026, ERP no "
        "tiene mar-may 2026, el banco no tiene jul-ago 2026 y el SII está completo.",
     [{"tipo": "ventana_desalineada", "fuente": "PK", "campo": "transacciones", "detalle": "solo el último mes (nov-2026) de 13"},
      {"tipo": "hueco_meses", "fuente": "ERP", "campo": "2026-03..2026-05", "detalle": "3 meses seguidos sin documentos, pagos ni movimientos"},
      {"tipo": "hueco_meses", "fuente": "BA", "campo": "2026-07..2026-08", "detalle": "2 meses sin movimientos"}],
     "advertir", "calificar con alerta de ventanas desalineadas: el cruce entre fuentes no es comparable y Payku no representa la historia")

# ---- e3: 4 meses, BA solo último mes, ERP con fechas de ene-2027, FA con hueco
r = base.nuevo_set("G03", "e", 3, "cuatro-meses-banco-un-mes-y-futuro", rubro="ferreteria", ventas=14_000_000,
                   n_meses=4, inicio_actividades="2026-08-01", tendencia=0.0, semilla=353)
c = r["carpeta"]
solo_ultimo_mes(c, "BA")
base.recortar_meses(c, ["2026-09"], fuentes=["FA"])
futuro(c, ["ERP"], "2026-11", "2027-01")
futuro(c, ["ERP"], "2026-10", "2027-02")
meta(r, "Ferretería con 4 meses de historia (ago-nov 2026): el banco trae solo nov-2026, el SII no trae sep-2026 y "
        "el ERP incluye documentos y movimientos fechados en ene y feb 2027.",
     [{"tipo": "historia_corta", "fuente": "varias", "campo": "n_meses", "detalle": "4 meses desde ago-2026"},
      {"tipo": "ventana_desalineada", "fuente": "BA", "campo": "movimientos", "detalle": "solo nov-2026, el resto de las fuentes tiene ago-nov"},
      {"tipo": "hueco_meses", "fuente": "FA", "campo": "2026-09", "detalle": "falta sep-2026 en boletas y resumen mensual"},
      {"tipo": "fecha_fuera_de_corte", "fuente": "ERP", "campo": "fecha", "detalle": "registros de ene y feb 2027, después del corte"}],
     "advertir", "calificar con alerta: historia de 4 meses, banco de 1 mes y fechas futuras que hay que excluir")

# ---- e4: 9 meses, huecos múltiples en todas, fuera de corte en PK y ERP, meses previos a la ventana en ERP
r = base.nuevo_set("G03", "e", 4, "nueve-meses-huecos-futuro-y-previos", rubro="comercio", ventas=9_000_000,
                   n_meses=9, inicio_actividades="2026-03-01", tendencia=0.0, semilla=354)
c = r["carpeta"]
base.recortar_meses(c, ["2026-05"])
base.recortar_meses(c, ["2026-08", "2026-09"], fuentes=["ERP", "BA"])
futuro(c, ["PK", "ERP", "BA"], "2026-11", "2026-12")
futuro(c, ["PK"], "2026-10", "2027-01")
antes(c, "2026-04", "2025-06")
meta(r, "Comercio con 9 meses de historia (mar-nov 2026), sin mayo en las 4 fuentes, sin ago-sep en ERP y banco, "
        "con registros dic-2026 y ene-2027 en Payku, ERP y banco, y documentos del ERP de jun-2025, anteriores al inicio de actividades.",
     [{"tipo": "historia_corta", "fuente": "varias", "campo": "n_meses", "detalle": "9 meses desde mar-2026"},
      {"tipo": "hueco_meses", "fuente": "varias", "campo": "2026-05", "detalle": "falta mayo en ERP, PK, BA y FA"},
      {"tipo": "ventana_desalineada", "fuente": "ERP", "campo": "2026-08..2026-09", "detalle": "ERP y banco sin ago-sep; Payku y SII con datos"},
      {"tipo": "fecha_fuera_de_corte", "fuente": "varias", "campo": "fecha", "detalle": "copias de nov-2026 y oct-2026 fechadas dic-2026 y ene-2027 en PK, ERP y BA"},
      {"tipo": "fecha_fuera_de_corte", "fuente": "ERP", "campo": "fecha", "detalle": "documentos de jun-2025, anteriores al inicio de actividades (mar-2026)"}],
     "advertir", "calificar con alerta: ventanas desalineadas en las 4 fuentes, huecos y fechas fuera de rango que no deben entrar al cálculo")

# ---- e5: 2 meses, ERP/BA/FA solo el último mes, PK solo con fechas posteriores al corte
r = base.nuevo_set("G03", "e", 5, "dos-meses-un-mes-y-pk-futuro", rubro="servicios_ti", ventas=7_000_000, n_meses=2,
                   inicio_actividades="2026-10-01", tendencia=0.0, semilla=355)
c = r["carpeta"]
for f in ("ERP", "BA", "FA"):
    solo_ultimo_mes(c, f)
futuro(c, ["PK"], "2026-11", "2026-12", solo_copia=False)
futuro(c, ["PK"], "2026-10", "2027-01", solo_copia=False)
meta(r, "Empresa de servicios TI iniciada oct-2026: ERP, banco y SII traen solo nov-2026 y todas las transacciones "
        "de Payku están fechadas en dic-2026 y ene-2027 (ninguna dentro del corte).",
     [{"tipo": "historia_corta", "fuente": "varias", "campo": "n_meses", "detalle": "2 meses desde oct-2026; las fuentes traen 1"},
      {"tipo": "ventana_desalineada", "fuente": "ERP", "campo": "ventana", "detalle": "ERP, BA y FA solo con nov-2026"},
      {"tipo": "fecha_fuera_de_corte", "fuente": "PK", "campo": "created_at", "detalle": "100 % de las transacciones posteriores al corte: Payku sin datos válidos"}],
     "bloquear", "no calificar: 1 mes de historia y la fuente de ventas digitales no tiene ningún dato dentro de la ventana")
