import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G07", "b")


def de_base(prefijo, fuente):
    """Archivo completo de una base limpia distinta (la pyme 'ajena')."""
    raiz = os.path.join(base.DATOS, "bases")
    nombre = next(n for n in sorted(os.listdir(raiz)) if n.startswith(prefijo))
    return base.leer(os.path.join(raiz, nombre), fuente)


# 1. ERP de otra empresa
r = base.copiar_base("B03", "G07", "b", 1, "erp-de-otra-empresa")
base.escribir(r["carpeta"], "ERP", de_base("B05", "ERP"))
base.escribir_meta(r, complejidad="baja", descripcion="Panadería cuyo ERP es el de la ferretería grande (B05): otro RUT y otra escala.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal",
               "detalle": "el ERP completo pertenece a otra empresa (RUT y volumen distintos al de pyme.json y FA)"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "el RUT del ERP no coincide con el de la pyme ni con FA; no se debe calificar con datos de otra empresa"})

# 2. Banco en USD
r = base.copiar_base("B01", "G07", "b", 2, "banco-en-usd")
def a_usd(d):
    c = d["crudo"]
    for cu in c["cuentas"]:
        cu["currency"] = "USD"
    for m in c["movimientos"]:
        m["currency"] = "USD"
base.mutar(r["carpeta"], "BA", a_usd)
base.escribir_meta(r, complejidad="baja", descripcion="Almacén chico con cuenta y movimientos del banco declarados en USD (montos intactos).",
    defectos=[{"tipo": "moneda", "fuente": "BA", "campo": "cuentas[].currency / movimientos[].currency",
               "detalle": "currency = USD en todo el banco mientras ERP, PK y DEC están en CLP"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "moneda del banco distinta de CLP: no se puede conciliar ni medir saldo en pesos; calificar con alerta"})

# 3. Representante de KYC que no está en FA
r = base.copiar_base("B06", "G07", "b", 3, "kyc-representante-ajeno")
def rep(d):
    d["crudo"]["representante"] = {"rut": "9876543-2", "nombre": "PERSONA AJENA A LA EMPRESA"}
base.mutar(r["carpeta"], "KYC", rep)
base.escribir_meta(r, complejidad="baja", descripcion="Restaurante cuyo KYC verifica a un representante que no figura entre los representantes de FA.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "KYC", "campo": "representante.rut",
               "detalle": "KYC.representante.rut 9876543-2 no está en FA.representantes (15006342-6)"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "quien se verificó no es representante de la empresa en SII; alerta de identidad, no calificar a ciegas"})

# 4. Payku de otra empresa
r = base.copiar_base("B07", "G07", "b", 4, "payku-de-otra-empresa")
base.escribir(r["carpeta"], "PK", de_base("B08", "PK"))
base.escribir_meta(r, complejidad="baja", descripcion="Servicios TI chica cuyo archivo Payku es el de la servicios TI grande (B08).",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "PK", "campo": None,
               "detalle": "PK completo de otra pyme: ventas Payku mucho mayores que las del ERP y FA de esta empresa"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "Payku no cuadra con ERP/FA/banco; las ventas se inflan con datos ajenos, avisar discrepancia de fuentes"})

# 5. Cabecera del ERP con el RUT y nombre de otra empresa (datos propios)
r = base.copiar_base("B04", "G07", "b", 5, "erp-cabecera-ajena")
ajeno = de_base("B09", "ERP")["crudo"]["empresa"]
def cab(d):
    d["crudo"]["empresa"]["id_fiscal"] = ajeno["id_fiscal"]
    d["crudo"]["empresa"]["razon_social"] = ajeno["razon_social"]
base.mutar(r["carpeta"], "ERP", cab)
base.escribir_meta(r, complejidad="baja", descripcion="Ferretería chica cuyo ERP trae movimientos propios pero la cabecera (RUT y razón social) de la constructora B09.",
    defectos=[{"tipo": "identidad_inconsistente", "fuente": "ERP", "campo": "empresa.id_fiscal / empresa.razon_social",
               "detalle": "cabecera del ERP con RUT y razón social de otra empresa; documentos y pagos siguen siendo propios"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "RUT del ERP distinto al de pyme.json y FA; alerta de vinculación aunque las cifras sean coherentes"})
