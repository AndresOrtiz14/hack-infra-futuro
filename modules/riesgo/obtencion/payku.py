"""Payku: lo que la pyme cobró de verdad. Docs: docs/referencias/payku-docs-oficial-es.md
(`GET /api/transaction`, paginado; `POST /api/conciliation`, ventanas de hasta 30 días)."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Dict, List

from .fuente import CONECTADA, VACIA, fallida, resultado
from .http import ClienteHTTP, ErrorFuente

POR_PAGINA = 1000  # Payku permite hasta 4000
MAX_PAGINAS = 50


def obtener(http: ClienteHTTP, base_url: str, token_publico: str, desde: date, hasta: date) -> Dict[str, Any]:
    cab = {"Authorization": f"Bearer {token_publico}"}
    base = base_url.rstrip("/")
    try:
        transacciones: List[Dict[str, Any]] = []
        truncado = True
        for pagina in range(1, MAX_PAGINAS + 1):
            resp = http.pedir("GET", f"{base}/transaction", headers=cab, fuente="PK", query={
                "date_init": desde.isoformat(), "date_end": hasta.isoformat(),
                "page": pagina, "per_page": POR_PAGINA,
            })
            lote = (resp or {}).get("transaction") or []
            transacciones.extend(lote)
            if len(lote) < POR_PAGINA:
                truncado = False
                break
        conciliaciones: List[Dict[str, Any]] = []
        inicio = desde
        while inicio <= hasta:
            fin = min(inicio + timedelta(days=29), hasta)
            resp = http.pedir("POST", f"{base}/conciliation", headers=cab, fuente="PK",
                              cuerpo={"date_init": inicio.isoformat(), "date_end": fin.isoformat()})
            conciliaciones.extend((resp or {}).get("conciliation") or [])
            inicio = fin + timedelta(days=1)
    except ErrorFuente as e:
        return fallida(e.motivo, desde=desde.isoformat(), hasta=hasta.isoformat())
    crudo = {"transacciones": transacciones, "conciliaciones": conciliaciones, "truncado": truncado}
    estado = CONECTADA if transacciones else VACIA
    return resultado(estado, crudo, motivo=None if transacciones else "sin_cobros",
                     desde=desde.isoformat(), hasta=hasta.isoformat())
