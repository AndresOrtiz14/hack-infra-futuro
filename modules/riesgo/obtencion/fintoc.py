"""Fintoc: el banco de la pyme (0.5.0). Movimientos de su cuenta, leídos con el `link_token` que deja el widget.

`GET /v1/accounts/{id}/movements?link_token=…&since=…&until=…&per_page=300&page=n`, header `Authorization: <llave
secreta>` (sin "Bearer"). Modo de prueba con llaves `sk_test_`. El `link_token` es de la pyme y nunca va al
navegador. Misma forma que `docs/hack-modelo-erp/adaptadores/src/fintoc.ts` (Danilo).
Escrito con la documentación, **no probado contra la API real** (igual que los otros clientes del módulo).
"""
from __future__ import annotations

from datetime import date
from typing import Any, Dict, List

from .fuente import CONECTADA, VACIA, fallida, resultado
from .http import ClienteHTTP, ErrorFuente

POR_PAGINA = 300
MAX_PAGINAS = 30


def obtener(http: ClienteHTTP, base_url: str, llave_secreta: str, link_token: str, cuenta_id: str,
            desde: date, hasta: date) -> Dict[str, Any]:
    cab = {"Authorization": llave_secreta}
    base = (base_url or "https://api.fintoc.com").rstrip("/")
    try:
        movimientos: List[Dict[str, Any]] = []
        truncado = True
        for pagina in range(1, MAX_PAGINAS + 1):
            resp = http.pedir("GET", f"{base}/v1/accounts/{cuenta_id}/movements", headers=cab, fuente="BA", query={
                "link_token": link_token, "since": desde.isoformat(), "until": hasta.isoformat(),
                "per_page": POR_PAGINA, "page": pagina,
            })
            lote = resp if isinstance(resp, list) else (resp or {}).get("data") or []
            movimientos.extend(lote)
            if len(lote) < POR_PAGINA:
                truncado = False
                break
        cuenta = http.pedir("GET", f"{base}/v1/accounts/{cuenta_id}", headers=cab, fuente="BA",
                            query={"link_token": link_token})
    except ErrorFuente as e:
        return fallida(e.motivo, desde=desde.isoformat(), hasta=hasta.isoformat())
    numero = str((cuenta or {}).get("number") or "")
    crudo = {
        "cuentas": [{"id": cuenta_id, "type": (cuenta or {}).get("type"), "currency": (cuenta or {}).get("currency"),
                     "number": f"****{numero[-4:]}" if numero else None,  # el número completo no se guarda
                     "balance": (cuenta or {}).get("balance")}],
        "movimientos": movimientos,
        "truncado": truncado,
    }
    estado = CONECTADA if movimientos else VACIA
    return resultado(estado, crudo, motivo=None if movimientos else "sin_movimientos",
                     desde=desde.isoformat(), hasta=hasta.isoformat())
