"""modules/riesgo: único punto de entrada del módulo. Otros módulos importan solo desde aquí.

- `armar_expediente(...)`: obtiene los datos primarios (Payku, Fapro, Croma, ERP) o los lee de
  demo/fixtures/pymes con USE_MOCKS=1.
- `evaluar_pyme(expediente)`: compuertas, variables, puntaje por área, disparadores T1–T13, primera
  calificación y base de faltantes ordenada por prioridad (pasos 1 a 7).
- `aplicar_respuestas(evaluacion, respuestas, expediente=...)`: revisión después de la entrevista, rechazo
  justificado o segunda calificación, filtro de calidad y salidas para la pyme y el banco (pasos 8 y 9).
"""
from .comun import CONECTADA, FALLIDA, FUENTES, VACIA, ExpedienteInvalido, SinConsentimiento
from .entrevista import aplicar_respuestas
from .evaluar import VERSION_MODELO, evaluar_pyme
from .obtencion import Conexiones, armar_expediente

__all__ = ["armar_expediente", "evaluar_pyme", "aplicar_respuestas", "Conexiones", "ExpedienteInvalido",
           "SinConsentimiento", "VERSION_MODELO", "FUENTES", "CONECTADA", "VACIA", "FALLIDA"]
