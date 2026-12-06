import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G07", "d")


def de_base(prefijo, fuente):
    raiz = os.path.join(base.DATOS, "bases")
    nombre = next(n for n in sorted(os.listdir(raiz)) if n.startswith(prefijo))
    return base.leer(os.path.join(raiz, nombre), fuente)


def rut_pyme(c):
    return json.load(open(os.path.join(c, "pyme.json")))["rut"]


def traspasos(c, fmt):
    """Reescribe el holder_id de los traspasos propios del banco con la función fmt(rut_con_puntos)."""
    def f(d):
        for m in d["crudo"]["movimientos"]:
            sa = m.get("sender_account") or {}
            ra = m.get("recipient_account") or {}
            if "TRASPASO" in (m.get("description") or ""):
                for cu in (sa, ra):
                    if cu and cu.get("holder_id"):
                        cu["holder_id"] = fmt(cu["holder_id"])
    base.mutar(c, "BA", f)


def sin_puntos(r): return r.replace(".", "")
def sin_puntos_ni_guion(r): return r.replace(".", "").replace("-", "")
def minuscula(r): return r.replace(".", "").lower()


EXTRA = lambda monto: [{"tipo": "traspaso_propio", "monto": monto, "mes": m, "glosa": "TRASPASO DE CUENTA PROPIA",
                        "en_erp": False} for m in ("2026-03", "2026-06", "2026-09", "2026-10")]

# 1. Dos pymes mezcladas: PK de una, ERP de otra, resto propio
r = base.copiar_base("B04", "G07", "d", 1, "pk-y-erp-de-dos-pymes")
base.escribir(r["carpeta"], "PK", de_base("B06", "PK"))
base.escribir(r["carpeta"], "ERP", de_base("B07", "ERP"))
base.escribir_meta(r, complejidad="media", descripcion="Ferretería chica (B04) con el Payku de un restaurante (B06) y el ERP de una servicios TI (B07): FA, banco, KYC y DEC propios.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "PK", "campo": None, "detalle": "PK completo de otra pyme (restaurante, escala distinta)"},
              {"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal", "detalle": "ERP completo de otra empresa (RUT y rubro distintos al de pyme.json y FA)"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "dos fuentes de empresas distintas mezcladas con las propias; el RUT del ERP no coincide y Payku no cuadra con banco ni FA: no calificar"})

# 2. Traspasos propios con el RUT sin puntos
ref = base.nueva_referencia("G07", "d", 6, "ref-restaurante-traspasos", rubro="restaurante", ventas=11_000_000, monto_rel=1.0,
                            banco_extra=EXTRA(4_000_000))
r = base.copiar_referencia(ref, 2, "traspasos-rut-sin-puntos")
traspasos(r["carpeta"], sin_puntos)
base.escribir_meta(r, complejidad="media", descripcion="Restaurante con 4 traspasos propios de 4 M cuyo RUT de contraparte viene sin puntos (76087882-0) y no con el formato del banco.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "BA", "campo": "movimientos[].sender_account.holder_id",
               "detalle": "RUT del titular de los traspasos propios sin puntos, distinto formato al de pyme.json"}],
    esperado={"excepcion": None, "aviso": "informar",
              "nota": "el RUT es el mismo con otro formato: normalizar y tratar los traspasos como propios; si no se normalizan, se cuentan como ingreso"})

# 3. Banco y ERP de otra pyme, PK y FA propios
r = base.copiar_base("B07", "G07", "d", 3, "banco-y-erp-ajenos")
base.escribir(r["carpeta"], "BA", de_base("B08", "BA"))
base.escribir(r["carpeta"], "ERP", de_base("B08", "ERP"))
base.escribir_meta(r, complejidad="media", descripcion="Servicios TI chica (B07) con banco y ERP de la servicios TI grande (B08); FA, PK, KYC y DEC propios.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal", "detalle": "ERP de otra empresa"},
              {"tipo": "identidad_inconsistente", "fuente": "BA", "campo": None, "detalle": "banco completo de otra empresa (saldos y volumen 16 veces mayores)"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "banco y ERP coinciden entre sí pero no con FA, PK ni pyme.json; capacidad de pago inflada con datos ajenos: no calificar"})

# 4. Traspasos propios con RUT en minúscula y sin guion, grandes
ref = base.nueva_referencia("G07", "d", 7, "ref-ferreteria-traspasos", rubro="ferreteria", ventas=8_000_000, monto_rel=1.0,
                            banco_extra=EXTRA(6_000_000))
r = base.copiar_referencia(ref, 4, "traspasos-rut-sin-guion")
traspasos(r["carpeta"], sin_puntos_ni_guion)
traspasos_ok = r["carpeta"]
def a_min(d):
    for m in d["crudo"]["movimientos"]:
        if "TRASPASO" in (m.get("description") or ""):
            for k in ("sender_account", "recipient_account"):
                cu = m.get(k)
                if cu and cu.get("holder_id"):
                    cu["holder_id"] = cu["holder_id"].lower()
base.mutar(traspasos_ok, "BA", a_min)
base.escribir_meta(r, complejidad="media", descripcion="Ferretería con 4 traspasos propios de 6 M (casi 1x las ventas del mes) con el RUT sin guion.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "BA", "campo": "movimientos[].sender_account.holder_id", "detalle": "RUT de traspasos propios sin puntos ni guion; el titular no se reconoce como la propia empresa"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "traspasos propios mal reconocidos pueden inflar el ingreso; advertir que no se pudo verificar el titular y no contarlos como venta"})

# 5. ALTA: identidad inconsistente en 3 fuentes, cada una con una empresa distinta
r = base.copiar_base("B09", "G07", "d", 5, "identidad-inconsistente-3-fuentes")
c = r["carpeta"]
aj_erp = de_base("B01", "ERP")["crudo"]["empresa"]
aj_fa = de_base("B02", "FA")["crudo"]
def erp(d):
    d["crudo"]["empresa"]["id_fiscal"] = aj_erp["id_fiscal"]
    d["crudo"]["empresa"]["razon_social"] = aj_erp["razon_social"]
base.mutar(c, "ERP", erp)
def fa(d):
    p = d["crudo"]["perfil"]["data"]["company"]
    p["rut"] = aj_fa["perfil"]["data"]["company"]["rut"]
    p["business_name"] = aj_fa["perfil"]["data"]["company"]["business_name"]
    d["crudo"]["socios"] = aj_fa["socios"]
    d["crudo"]["representantes"] = aj_fa["representantes"]
base.mutar(c, "FA", fa)
def kyc(d):
    d["crudo"]["representante"] = {"rut": "7654321-K", "nombre": "REPRESENTANTE DE OTRA EMPRESA"}
base.mutar(c, "KYC", kyc)
base.escribir_meta(r, complejidad="alta", descripcion="Constructora (B09) cuyo ERP lleva el RUT de B01, el perfil/socios/representantes de FA son los de B02 y el KYC verifica a un tercero; solo pyme.json, DEC, PK y banco son propios.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal / razon_social", "detalle": "cabecera del ERP con RUT y razón social de la B01"},
              {"tipo": "identidad_inconsistente", "fuente": "FA", "campo": "perfil.rut / socios / representantes", "detalle": "perfil, socios y representantes del SII de la B02, no de la pyme"},
              {"tipo": "identidad_inconsistente", "fuente": "KYC", "campo": "representante.rut", "detalle": "KYC verifica a un RUT que no es representante ni socio de ninguna fuente"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "tres fuentes dicen tres identidades distintas y ninguna coincide con pyme.json: no se puede afirmar de quién son los datos; no calificar"})
