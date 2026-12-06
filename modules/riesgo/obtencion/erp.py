"""ERP: cualquier ERP conectado por un adaptador al modelo común
(docs/financiamiento/modelo-de-datos-sucy-y-higestio.md).

Un adaptador implementa `leer(desde, hasta)` y devuelve el modelo común:
{empresa, contrapartes, documentos, pagos, cuentas, movimientos}.
Los adaptadores reales de SUCY y HiGestio están por escribir (los define Danilo).
"""
from __future__ import annotations

from datetime import date
from typing import Any, Dict, Protocol

from .fuente import CONECTADA, VACIA, fallida, resultado
from .http import ErrorFuente

ENTIDADES = ("empresa", "contrapartes", "documentos", "pagos", "cuentas", "movimientos")


class AdaptadorERP(Protocol):
    nombre: str

    def leer(self, desde: date, hasta: date) -> Dict[str, Any]: ...


def obtener(adaptador: AdaptadorERP, desde: date, hasta: date) -> Dict[str, Any]:
    rango = {"desde": desde.isoformat(), "hasta": hasta.isoformat()}
    try:
        datos = adaptador.leer(desde, hasta)
    except ErrorFuente as e:
        return fallida(e.motivo, **rango)
    faltan = [e for e in ENTIDADES if e not in datos]
    if faltan:
        return fallida("modelo_comun_incompleto:" + ",".join(faltan), datos, **rango)
    crudo = dict(datos, adaptador=adaptador.nombre)
    estado = CONECTADA if datos["documentos"] else VACIA
    return resultado(estado, crudo, motivo=None if datos["documentos"] else "sin_documentos", **rango)
