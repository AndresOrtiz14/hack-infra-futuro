"""PLANTILLA: pendiente de validación de Danilo.

Corre el modelo de riesgo de Marco (modules/riesgo, solo su punto de entrada) con los
datos de prueba de la panadería y deja su salida en src/fixtures/modelo/:

  m<M>-p<P>-primera.json  primera calificación (evaluar_pyme) pidiendo M millones a P meses
  m<M>-p<P>-segunda.json  después de la entrevista (aplicar_respuestas con respuestas-buenas.json)

No se sube al repo (pruebas ciegas de riesgo, ver .gitignore). No modifica nada de riesgo.
"""
import json
import os
import sys

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SALIDA = os.path.join(RAIZ, "modules", "web", "src", "fixtures", "modelo")
SLUG = "panaderia-los-aromos"

sys.path.insert(0, os.path.join(RAIZ, "modules"))
os.environ.setdefault("USE_MOCKS", "1")
os.chdir(RAIZ)

import riesgo  # noqa: E402

pyme = {"rut": "76543210-K", "razon_social": "Panadería Los Aromos SpA", "slug": SLUG}
consentimiento = {"alcance": ["DEC", "KYC", "ERP", "PK", "FA", "CR"], "aceptado_en": "2026-12-06T09:00:00-03:00"}

# Montos y plazos que la pyme puede elegir en la interfaz (src/config.ts debe calzar con estos).
# Los botones muestran 5, 10, 15, 20 y 25; "Otro" deja escribir cualquier monto entero entre 1 y 30 millones.
MONTOS_M = tuple(range(1, 31))
PLAZOS = (12, 24, 36)

FX = os.path.join(RAIZ, "demo", "fixtures", "pymes", SLUG)
with open(os.path.join(FX, "dec.json"), encoding="utf-8") as f:
    declarado_base = json.load(f)["crudo"]
with open(os.path.join(FX, "respuestas-buenas.json"), encoding="utf-8") as f:
    respuestas = json.load(f)

os.makedirs(SALIDA, exist_ok=True)
for viejo in os.listdir(SALIDA):
    if viejo.endswith(".json"):
        os.remove(os.path.join(SALIDA, viejo))

version = None
for m in MONTOS_M:
    for p in PLAZOS:
        declarado = {**declarado_base, "monto_solicitado": m * 1_000_000, "plazo_meses": p}
        expediente = riesgo.armar_expediente(pyme, consentimiento=consentimiento, declarado=declarado, usar_mocks=True)
        evaluacion = riesgo.evaluar_pyme(expediente)
        ids = {f["id"] for f in evaluacion["faltantes"]}
        segunda = riesgo.aplicar_respuestas(evaluacion, [r for r in respuestas if r["id"] in ids], expediente=expediente)
        version = evaluacion.get("version_modelo")
        for nombre, datos in ((f"m{m}-p{p}-primera.json", evaluacion), (f"m{m}-p{p}-segunda.json", segunda)):
            with open(os.path.join(SALIDA, nombre), "w", encoding="utf-8") as f:
                json.dump(datos, f, ensure_ascii=False, indent=1, default=str)

print(f"fixtures del modelo listos en src/fixtures/modelo/ ({len(MONTOS_M) * len(PLAZOS)} escenarios, modelo {version})")
