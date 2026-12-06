"""Llamadas HTTP con timeout, reintentos y trace enmascarado. Solo biblioteca estándar."""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, List, Optional

TIMEOUT_LLAMADA_S = 60
REINTENTOS = 2


class ErrorFuente(Exception):
    """Una fuente no respondió bien. `motivo` es corto y va al expediente."""

    def __init__(self, motivo: str, detalle: str = "", codigo: Optional[int] = None):
        super().__init__(f"{motivo}: {detalle}" if detalle else motivo)
        self.motivo = motivo
        self.codigo = codigo


_RUT = re.compile(r"\b(\d{1,2})\.?(\d{3})\.?(\d{3})-?([\dkK])\b")
_CORREO = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")


def enmascarar(texto: str) -> str:
    """RUT y correos enmascarados para el trace (regla del CLAUDE.md)."""
    texto = _RUT.sub(lambda m: "**.***." + m.group(3)[-3:] + "-" + m.group(4), texto)
    return _CORREO.sub("***@***", texto)


Trace = List[Dict[str, Any]]


class ClienteHTTP:
    """Envuelve urllib. Se puede reemplazar por un falso en las pruebas (mismo método `pedir`)."""

    def __init__(self, trace: Optional[Trace] = None, timeout_s: float = TIMEOUT_LLAMADA_S,
                 reintentos: int = REINTENTOS, dormir: Callable[[float], None] = time.sleep):
        self.trace = trace if trace is not None else []
        self.timeout_s = timeout_s
        self.reintentos = reintentos
        self.dormir = dormir

    def pedir(self, metodo: str, url: str, *, headers: Optional[Dict[str, str]] = None,
              query: Optional[Dict[str, Any]] = None, cuerpo: Optional[Dict[str, Any]] = None,
              fuente: str = "") -> Any:
        if query:
            url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(
                {k: v for k, v in query.items() if v is not None})
        datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
        cab = {"Accept": "application/json", "Content-Type": "application/json"}
        cab.update(headers or {})
        ultimo: Optional[ErrorFuente] = None
        for intento in range(self.reintentos + 1):
            inicio = time.monotonic()
            try:
                req = urllib.request.Request(url, data=datos, headers=cab, method=metodo)
                with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                    respuesta = json.loads(resp.read().decode() or "null")
                self._anotar(fuente, metodo, url, 200, inicio, intento)
                return respuesta
            except urllib.error.HTTPError as e:
                self._anotar(fuente, metodo, url, e.code, inicio, intento)
                if e.code in (401, 403):
                    raise ErrorFuente("credencial_rechazada", str(e.code), e.code)
                if e.code == 429:
                    raise ErrorFuente("cuota_agotada", str(e.code), e.code)
                ultimo = ErrorFuente("error_http", str(e.code), e.code)
                if e.code < 500:
                    raise ultimo
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                self._anotar(fuente, metodo, url, None, inicio, intento)
                ultimo = ErrorFuente("timeout_o_red", type(e).__name__)
            except json.JSONDecodeError:
                raise ErrorFuente("respuesta_no_json")
            if intento < self.reintentos:
                self.dormir(2 ** intento)
        assert ultimo is not None
        raise ultimo

    def _anotar(self, fuente: str, metodo: str, url: str, codigo: Optional[int],
                inicio: float, intento: int) -> None:
        self.trace.append({
            "fuente": fuente, "metodo": metodo, "url": enmascarar(url), "codigo": codigo,
            "ms": round((time.monotonic() - inicio) * 1000), "intento": intento,
        })
