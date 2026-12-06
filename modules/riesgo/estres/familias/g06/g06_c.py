import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G06", "c")


def socios(f):
    """f(lista de pct) -> lista nueva de pct."""
    def fn(d):
        lst = d["crudo"]["socios"]["data"]["Socios"]
        nuevos = f([float(s["porcentaje_capital"]) for s in lst])
        for s, p in zip(lst, nuevos):
            s["porcentaje_capital"] = f"{p:.3f}"
            s["porcentaje_utilidad"] = f"{p:.3f}"
    return fn


def inicio_futuro(fecha):
    a, m, dd = fecha.split("-")

    def fn(d):
        cr = d["crudo"]
        cr["perfil"]["data"]["company"]["start_activities_date"] = f"{fecha} 00:00:00"
        cr["carpeta_tributaria"]["data"]["Datos del Contribuyente"]["Fecha de Inicio de Actividades"] = f"{dd}/{m}/{a}"
        for k in ("socios", "representantes"):
            for x in cr[k]["data"].get("Socios", cr[k]["data"].get("representantes", [])):
                for kk in x:
                    if kk.startswith("fecha_incorporacion"):
                        x[kk] = fecha
    return fn


def inicio_pyme(fecha):
    def fn(d):
        cr = d["crudo"]
        for k, v in list(cr.items()):
            if isinstance(v, dict) and "inicio" in v:
                v["inicio"] = fecha
    return fn


# 1: socios suman 0 %
r = base.copiar_base("B03", "G06", "c", 1, "socios-suman-cero")
base.mutar(r["carpeta"], "FA", socios(lambda l: [0.0] * len(l)))
base.escribir_meta(r, complejidad="media", descripcion="B03 con todos los socios del SII con 0 % de capital y de utilidad.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "FA", "campo": "socios.Socios[].porcentaje_capital",
                              "detalle": "la participación de los socios suma 0 %"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "una sociedad sin dueños no existe: avisar que la estructura de propiedad no es confiable (no cuenta como 'sin socios sancionados' verificado)"})

# 2: socios suman 300 %
r = base.copiar_base("B05", "G06", "c", 2, "socios-suman-300")
base.mutar(r["carpeta"], "FA", socios(lambda l: [300.0 / len(l)] * len(l)))
base.escribir_meta(r, complejidad="media", descripcion="B05 con socios cuyas participaciones suman 300 %.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "FA", "campo": "socios.Socios[].porcentaje_capital",
                              "detalle": "la participación de los socios suma 300 % (cada uno con 300/n %)"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "más de 100 % de capital es imposible: advertir; no usar los porcentajes para decidir la persona clave"})

# 3: inicio de actividades en el futuro
r = base.copiar_base("B07", "G06", "c", 3, "inicio-en-el-futuro")
base.mutar(r["carpeta"], "FA", inicio_futuro("2027-06-15"))
base.mutar(r["carpeta"], "ERP", inicio_pyme("2027-06-15"))
base.escribir_meta(r, complejidad="media", descripcion="B07 con inicio de actividades el 2027-06-15 en SII, carpeta tributaria y ERP, aunque tiene 13 meses de ventas.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "varias", "campo": "start_activities_date / Fecha de Inicio de Actividades / empresa.inicio",
                              "detalle": "inicio de actividades posterior a la fecha de corte, con ventas anteriores a esa fecha"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "no se puede tener ventas antes de iniciar actividades: advertir; la antigüedad del negocio no es confiable"})

# 4: ventas idénticas todos los meses (legítimo)
ref = base.nueva_referencia("G06", "c", 6, "ventas-planas", rubro="servicios_ti", ventas=8_000_000, tendencia=0.0,
                            estacional="plano", ruido=0.0, clientes=(0.5, 0.3, 0.2), monto_rel=1.0, semilla=64)
r = base.copiar_referencia(ref, 4, "ventas-identicas")
base.escribir_meta(r, complejidad="media", descripcion="Servicios TI con contrato fijo: ventas netas idénticas los 13 meses, sin tendencia ni estacionalidad ni ruido.",
                   defectos=[{"tipo": "valor_implausible", "fuente": "varias", "campo": "VENTA.total_neto / documentos[venta].neto",
                              "detalle": "ventas idénticas todos los meses (legítimo: contrato de servicio fijo)"}],
                   esperado={"excepcion": None, "aviso": "informar",
                             "nota": "dato raro pero legítimo: calificar con normalidad; a lo más informar que no hay variación mensual"})

# 5: mezcla: socios 300 % más inicio futuro en otra base
r = base.copiar_base("B09", "G06", "c", 5, "socios-300-e-inicio-futuro")
base.mutar(r["carpeta"], "FA", socios(lambda l: [150.0, 150.0, 0.0][:len(l)] if len(l) == 3 else [150.0] * len(l)))
base.mutar(r["carpeta"], "FA", inicio_futuro("2027-01-02"))
base.escribir_meta(r, complejidad="media", descripcion="B09 con socios que suman >100 % y además inicio de actividades futuro (2027-01-02) en el SII.",
                   defectos=[{"tipo": "valor_imposible", "fuente": "FA", "campo": "socios.Socios[].porcentaje_capital",
                              "detalle": "participaciones de los socios por sobre 100 % (suma 300 % o 300/n)"},
                             {"tipo": "valor_imposible", "fuente": "FA", "campo": "start_activities_date",
                              "detalle": "inicio de actividades en el futuro respecto del corte"}],
                   esperado={"excepcion": None, "aviso": "advertir",
                             "nota": "dos imposibles sobre el SII: advertir con ambos avisos; no confiar en antigüedad ni propiedad"})
