import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G02", "a")

NOMBRES = {"ERP": "ERP", "PK": "Payku", "BA": "banco", "CR": "Croma", "FA": "Fuente Abierta"}

CASOS = [
    (1, "B01", "ERP", "timeout", "erp-timeout"),
    (2, "B03", "PK", "http_500", "payku-http500"),
    (3, "B04", "BA", "credenciales", "banco-credenciales"),
    (4, "B06", "CR", "sin_fixture", "croma-sin-fixture"),
    (5, "B07", "FA", "http_500", "fa-http500"),
]

for n, b, f, motivo, slug in CASOS:
    r = base.copiar_base(b, "G02", "a", n, slug)
    base.poner_estado(r["carpeta"], f, "fallida", motivo, vaciar=True)
    base.escribir_meta(
        r, complejidad="baja",
        descripcion=f"{b} con {NOMBRES[f]} marcada fallida (motivo {motivo}) y sin datos.",
        defectos=[{"tipo": "fuente_fallida", "fuente": f, "campo": "estado",
                   "detalle": f"estado=fallida, motivo={motivo}, crudo vacío"}],
        esperado={"excepcion": None, "aviso": "advertir",
                  "nota": f"{NOMBRES[f]} no respondió ({motivo}); se califica con las otras seis y se avisa cuál cayó"})
