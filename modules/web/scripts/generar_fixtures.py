"""PLANTILLA: pendiente de validación de Danilo.

Corre el modelo de riesgo de Marco (modules/riesgo, solo su punto de entrada) con los
datos de prueba de la panadería y deja su salida en src/fixtures/modelo/:

  evaluacion.json  primera calificación (evaluar_pyme)
  segunda.json     después de la entrevista (aplicar_respuestas con respuestas-buenas.json)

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

expediente = riesgo.armar_expediente(pyme, consentimiento=consentimiento, usar_mocks=True)
evaluacion = riesgo.evaluar_pyme(expediente)
with open(os.path.join(RAIZ, "demo", "fixtures", "pymes", SLUG, "respuestas-buenas.json"), encoding="utf-8") as f:
    respuestas = json.load(f)
segunda = riesgo.aplicar_respuestas(evaluacion, respuestas, expediente=expediente)

os.makedirs(SALIDA, exist_ok=True)
for nombre, datos in (("evaluacion.json", evaluacion), ("segunda.json", segunda)):
    with open(os.path.join(SALIDA, nombre), "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, indent=1, default=str)
print("fixtures del modelo listos en src/fixtures/modelo/ (modelo", evaluacion.get("version_modelo"), ")")
