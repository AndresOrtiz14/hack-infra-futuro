import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G01", "b")

# 1. DEC sin monto
r = base.copiar_base("B03", "G01", "b", 1, "dec-sin-monto")
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].pop("monto_solicitado", None) and None)
base.escribir_meta(r, complejidad="baja", descripcion="Panadería con la declaración sin monto solicitado.",
    defectos=[{"tipo": "sin_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "DEC sin monto_solicitado"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "no hay DSCR ni cuota nueva; calificar solo con alerta de monto faltante"})

# 2. DEC ausente
r = base.copiar_base("B01", "G01", "b", 2, "dec-ausente")
base.borrar_fuente(r["carpeta"], "DEC")
base.escribir_meta(r, complejidad="baja", descripcion="Almacén chico sin archivo de declaración.",
    defectos=[{"tipo": "fuente_ausente", "fuente": "DEC", "campo": None, "detalle": "se borra DEC"}],
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "sin declaración no hay monto, plazo ni deuda declarada; no se debe calificar"})

# 3. KYC ausente
r = base.copiar_base("B06", "G01", "b", 3, "kyc-ausente")
base.borrar_fuente(r["carpeta"], "KYC")
base.escribir_meta(r, complejidad="baja", descripcion="Restaurante sin archivo de identidad (KYC).",
    defectos=[{"tipo": "fuente_ausente", "fuente": "KYC", "campo": None, "detalle": "se borra KYC"}],
    esperado={"excepcion": None, "aviso": "advertir",
              "nota": "identidad sin verificar; calificar con alerta visible de KYC faltante"})

# 4. consentimiento sin aceptado_en
r = base.copiar_base("B07", "G01", "b", 4, "consentimiento-sin-fecha")
base.escribir_meta(r, complejidad="baja", descripcion="Alcance completo pero el consentimiento no trae aceptado_en.",
    defectos=[{"tipo": "consentimiento", "fuente": "consentimiento", "campo": "aceptado_en",
               "detalle": "consentimiento sin aceptado_en"}],
    consentimiento={"alcance": list(base.FUENTES)},
    esperado={"excepcion": "SinConsentimiento", "aviso": "bloquear",
              "nota": "sin fecha de aceptación no se puede probar el consentimiento; no calificar"})

# 5. alcance vacío
r = base.copiar_base("B09", "G01", "b", 5, "alcance-vacio")
base.escribir_meta(r, complejidad="baja", descripcion="Consentimiento con alcance vacío: ninguna fuente autorizada.",
    defectos=[{"tipo": "consentimiento", "fuente": "consentimiento", "campo": "alcance",
               "detalle": "alcance = []"}],
    consentimiento={"alcance": [], "aceptado_en": base.ACEPTADO_EN},
    esperado={"excepcion": None, "aviso": "bloquear",
              "nota": "nada autorizado: todas las fuentes quedan escondidas; no se debe calificar"})
