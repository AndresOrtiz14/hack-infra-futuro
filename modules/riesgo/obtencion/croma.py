"""Croma: sanciones de la CMF y sentencias publicadas del PJUD, buscadas por nombre.

- No hay búsqueda por RUT: los resultados son coincidencias de nombre (riesgo de homónimos).
- 1 crédito por consulta y 100 consultas cada 24 h por endpoint chileno: hay caché y contador.
"""
from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional, Tuple

from ..comun import normalizar_nombre  # noqa: F401 (se re-exporta)
from .fuente import CONECTADA, FALLIDA, VACIA, fallida, resultado
from .http import ClienteHTTP, ErrorFuente

BASE_URL = "https://api.croma.run"
ENDPOINTS = {
    "sancion_cmf": "/cl/cmf/sanctions-search/v1",
    "sentencia_civil": "/cl/pjud/civil-court-rulings-search/v1",
    "sentencia_laboral": "/cl/pjud/labor-court-rulings-search/v1",
    "cobranza_laboral": "/cl/pjud/labor-collection-court-rulings-search/v1",
}
CACHE_S = 7 * 24 * 3600
CUOTA_DIARIA = 100
RESERVA = 10  # con menos que esto, solo se busca la razón social y el representante


class CacheCroma:
    """Caché en un archivo JSON: {clave: [epoch, resultados]} y {dia: {endpoint: usadas}}."""

    def __init__(self, ruta: Optional[str] = None, reloj=time.time):
        self.ruta, self.reloj = ruta, reloj
        self.datos: Dict[str, Any] = {"resultados": {}, "uso": {}}
        if ruta and os.path.exists(ruta):
            with open(ruta) as f:
                self.datos = json.load(f)

    def _dia(self) -> str:
        return time.strftime("%Y-%m-%d", time.gmtime(self.reloj()))

    def buscar(self, clave: str) -> Optional[List[Any]]:
        fila = self.datos["resultados"].get(clave)
        if fila and self.reloj() - fila[0] < CACHE_S:
            return fila[1]
        return None

    def guardar(self, clave: str, resultados: List[Any]) -> None:
        self.datos["resultados"][clave] = [self.reloj(), resultados]
        self._persistir()

    def restantes(self, endpoint: str) -> int:
        return CUOTA_DIARIA - self.datos["uso"].get(self._dia(), {}).get(endpoint, 0)

    def contar(self, endpoint: str) -> None:
        dia = self.datos["uso"].setdefault(self._dia(), {})
        dia[endpoint] = dia.get(endpoint, 0) + 1
        self._persistir()

    def _persistir(self) -> None:
        if self.ruta:
            with open(self.ruta, "w") as f:
                json.dump(self.datos, f)


def obtener(http: ClienteHTTP, api_key: str, personas: List[Dict[str, str]],
            cache: Optional[CacheCroma] = None, base_url: str = BASE_URL) -> Dict[str, Any]:
    """`personas`: [{"nombre", "rol"}] con rol razon_social | representante | socio.
    Devuelve una búsqueda por (persona, endpoint) en `crudo.busquedas`."""
    if not personas:
        return resultado(VACIA, {"busquedas": []}, motivo="sin_nombres")
    cache = cache or CacheCroma()
    prioridad = {"razon_social": 0, "representante": 1, "socio": 2}
    personas = sorted(personas, key=lambda p: prioridad.get(p["rol"], 3))
    busquedas: List[Dict[str, Any]] = []
    partes: Dict[str, str] = {}
    cab = {"Authorization": f"Bearer {api_key}"}
    for p in personas:
        nombre = normalizar_nombre(p["nombre"])
        for tipo, ruta in ENDPOINTS.items():
            clave = f"{tipo}|{nombre}"
            parte = f"{p['rol']}:{tipo}"
            res = cache.buscar(clave)
            estado = "cache"
            if res is None:
                minimo = RESERVA if p["rol"] == "socio" else 1
                if cache.restantes(ruta) < minimo:
                    partes[parte] = FALLIDA
                    busquedas.append({"nombre": nombre, "rol": p["rol"], "tipo": tipo,
                                      "estado": "no_consultada", "motivo": "cuota_reservada", "resultados": []})
                    continue
                try:
                    resp = http.pedir("POST", base_url + ruta, headers=cab, fuente="CR",
                                      cuerpo={"query": nombre, "per_page": 20})
                    cache.contar(ruta)
                except ErrorFuente as e:
                    partes[parte] = FALLIDA
                    busquedas.append({"nombre": nombre, "rol": p["rol"], "tipo": tipo,
                                      "estado": "no_consultada", "motivo": e.motivo, "resultados": []})
                    continue
                res = (resp or {}).get("results") or []
                cache.guardar(clave, res)
                estado = "consultada"
            partes[parte] = CONECTADA
            busquedas.append({"nombre": nombre, "rol": p["rol"], "tipo": tipo,
                              "estado": estado, "resultados": res})
    crudo = {"busquedas": busquedas}
    if partes and all(e == FALLIDA for e in partes.values()):
        return fallida("todas_las_busquedas_fallaron", crudo, partes=partes)
    return resultado(CONECTADA, crudo, partes=partes)
