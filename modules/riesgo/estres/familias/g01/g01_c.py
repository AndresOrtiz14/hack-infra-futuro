import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G01", "c")

SIN = lambda fs: [f for f in base.FUENTES if f not in fs]

# 1: DEC sin monto en una base con DSCR < 1 (B10)
r = base.copiar_base("B10", "G01", "c", 1, "dec-sin-monto-dscr-bajo")
base.mutar(r["carpeta"], "DEC", lambda d: d["crudo"].pop("monto_solicitado"))
base.escribir_meta(r, complejidad="media", descripcion="B10 (cuota 8 % de ventas, monto 4x) con la declaración sin monto_solicitado.",
    defectos=[{"tipo": "sin_monto", "fuente": "DEC", "campo": "monto_solicitado", "detalle": "se borra el monto de una pyme con DSCR < 1"}],
    esperado={"excepcion": "TypeError", "aviso": "bloquear", "nota": "hoy armar_expediente revienta con TypeError (monto None en un int); lo correcto es un bloqueo claro. Sin monto no hay cuota nueva ni DSCR; no calificar, y menos aprobar"})

# 2: referencia propia con ERP escondido (T1/T2/T3/T7 vienen del cruce ERP)
ref = base.nueva_referencia("G01", "c", 6, "ref-erp-compras-omitidas", rubro="comercio", ventas=10_000_000, erp_omite_compras=True,
                            tgr_deuda=4_000_000, cedido=0.15, cuota_rel=0.05, monto_rel=1.5)
r = base.copiar_referencia(ref, 2, "erp-escondido-con-senales")
base.escribir_meta(r, complejidad="media", descripcion="Pyme con compras que el ERP omite, deuda TGR y factoring; el consentimiento deja fuera el ERP.",
    alcance=SIN(["ERP"]),
    defectos=[{"tipo": "fuente_escondida", "fuente": "ERP", "campo": "alcance", "detalle": "ERP fuera del alcance justo donde estaban las señales de compras omitidas y factoring"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "calificar solo con alerta: sin ERP no se ven T1/T2/T3/T7, el puntaje es optimista"})

# 3: Payku escondido con Payku que no llega al banco
ref = base.nueva_referencia("G01", "c", 7, "ref-payku-no-llega", rubro="comercio", ventas=15_000_000, pk_share=0.6,
                            payku_no_llega=0.4, cuota_rel=0.03, monto_rel=1.0)
r = base.copiar_referencia(ref, 3, "payku-escondido-con-t1")
base.escribir_meta(r, complejidad="media", descripcion="60 % de ventas por Payku y 40 % de esos depósitos desviados; Payku queda fuera del alcance.",
    alcance=SIN(["PK"]),
    defectos=[{"tipo": "fuente_escondida", "fuente": "PK", "campo": "alcance", "detalle": "Payku fuera del alcance; el desvío de depósitos no se puede cruzar con el banco"}],
    esperado={"excepcion": None, "aviso": "advertir", "nota": "alerta: sin Payku no se detecta que parte de las ventas no llega a la cuenta"})

# 4: alcance como texto en vez de lista
r = base.copiar_base("B03", "G01", "c", 4, "alcance-como-texto")
base.escribir_meta(r, complejidad="media", descripcion="Consentimiento cuyo alcance es un string 'ERP,PK,BA,FA,CR,DEC,KYC' y no una lista.",
    consentimiento={"alcance": ",".join(base.FUENTES), "aceptado_en": base.ACEPTADO_EN},
    defectos=[{"tipo": "consentimiento", "fuente": "consentimiento", "campo": "alcance", "detalle": "alcance como texto separado por comas; 'in' sobre un string cuela subcadenas"}],
    esperado={"excepcion": "SinConsentimiento", "aviso": "bloquear", "nota": "un alcance que no es lista no es un consentimiento válido; rechazar o normalizar con alerta, nunca leer fuentes por subcadena"})

# 5: fuente desconocida en el alcance
r = base.copiar_base("B06", "G01", "c", 5, "fuente-desconocida-en-alcance")
base.escribir_meta(r, complejidad="media", descripcion="Alcance con las 7 fuentes más 'SAP', que el sistema no conoce.",
    alcance=list(base.FUENTES) + ["SAP"],
    defectos=[{"tipo": "consentimiento", "fuente": "consentimiento", "campo": "alcance", "detalle": "fuente 'SAP' consentida pero inexistente"}],
    esperado={"excepcion": "SinConsentimiento", "aviso": "advertir", "nota": "hoy rechaza todo el set por la fuente desconocida; mejor ignorarla la fuente desconocida sin romper y avisar que el alcance trae algo no reconocido"})
