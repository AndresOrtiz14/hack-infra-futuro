"""Fapro: lo que el SII sabe de la pyme. Base https://api.fapro.app.

Requisitos (de su documentación):
- login con la cuenta de Fapro del equipo -> Bearer de 9 h;
- la pyme enrolada con su Clave SII; con certificado digital, socios, representantes y TGR vienen vacíos sin error;
- RUT siempre NNNNNNNN-D con K mayúscula.

La Clave SII solo se reenvía a Fapro para enrolar: no se guarda en el expediente ni en el trace.
"""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from typing import Any, Callable, Dict, List, Optional, Tuple

from .fuente import CONECTADA, FALLIDA, VACIA, fallida, resultado
from .http import ClienteHTTP, ErrorFuente

BASE_URL = "https://api.fapro.app"
VIGENCIA_TOKEN_S = 9 * 3600 - 300  # 9 h menos un margen


def formatear_rut(rut: str) -> str:
    limpio = rut.replace(".", "").replace(" ", "").upper()
    if "-" not in limpio:
        limpio = limpio[:-1] + "-" + limpio[-1]
    return limpio


class SesionFapro:
    """Un token para todo el equipo, renovado cada 9 h."""

    def __init__(self, http: ClienteHTTP, email: str, password: str, base_url: str = BASE_URL,
                 reloj: Callable[[], float] = time.time):
        self.http, self.email, self.password, self.base = http, email, password, base_url.rstrip("/")
        self.reloj = reloj
        self._token: Optional[str] = None
        self._vence = 0.0

    def token(self) -> str:
        if self._token is None or self.reloj() >= self._vence:
            resp = self.http.pedir("POST", f"{self.base}/api/v1.0/login", fuente="FA",
                                   cuerpo={"email": self.email, "password": self.password})
            tok = ((resp or {}).get("data") or {}).get("accessToken")
            if not tok:
                raise ErrorFuente("login_sin_token")
            self._token, self._vence = tok, self.reloj() + VIGENCIA_TOKEN_S
        return self._token

    def get(self, ruta: str, **query: Any) -> Any:
        return self.http.pedir("GET", f"{self.base}{ruta}", fuente="FA", query=query or None,
                               headers={"Authorization": f"Bearer {self.token()}"})

    def post(self, ruta: str, cuerpo: Dict[str, Any]) -> Any:
        return self.http.pedir("POST", f"{self.base}{ruta}", fuente="FA", cuerpo=cuerpo,
                               headers={"Authorization": f"Bearer {self.token()}"})


def _meses(hasta: date, n: int = 12) -> List[str]:
    """Los n meses cerrados que terminan en `hasta`, como AAAAMM."""
    a, m, out = hasta.year, hasta.month, []
    for _ in range(n):
        out.append(f"{a}{m:02d}")
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    return list(reversed(out))


def _tiene_datos(resp: Any) -> bool:
    """¿La respuesta trae algo? Una lista vacía, en cualquier nivel de `data`, es vacía."""
    data = (resp or {}).get("data") if isinstance(resp, dict) else resp
    if data in (None, [], {}):
        return False
    if isinstance(data, dict):
        listas = [v for v in data.values() if isinstance(v, list)]
        if listas and len(listas) == len(data) and all(len(v) == 0 for v in listas):
            return False
    return True


def _sin_pdf(resp: Any) -> Any:
    """El certificado trae PDFs en base64: no se guardan en el expediente."""
    data = (resp or {}).get("data") if isinstance(resp, dict) else None
    if isinstance(data, dict):
        resp = dict(resp)
        resp["data"] = {k: ("<pdf omitido>" if isinstance(v, str) and v.startswith("JVBER") else v)
                        for k, v in data.items()}
    return resp


def obtener(sesion: SesionFapro, rut: str, razon_social: str, desde: date, hasta: date,
            clave_sii: Optional[str] = None) -> Dict[str, Any]:
    rut = formatear_rut(rut)
    rango = {"desde": desde.isoformat(), "hasta": hasta.isoformat()}
    try:
        estado = sesion.get(f"/api/v2/empresas/{rut}/estado")
        enrolada = bool(((estado or {}).get("data") or {}).get("conectada"))
        enrolada_ahora = False
        if not enrolada:
            if not clave_sii:
                return fallida("sin_enrolar", {"estado": estado}, **rango)
            sesion.post("/api/v1.0/company/create_from_password",
                        {"rut": rut, "password": clave_sii, "rz": razon_social})
            enrolada_ahora = True
    except ErrorFuente as e:
        return fallida(e.motivo, **rango)

    fi, ff = desde.isoformat(), hasta.isoformat()
    pedidos: Dict[str, Tuple[str, Dict[str, Any]]] = {
        # la carpeta tributaria tarda ~20 s: va primera para que parta antes
        "carpeta_tributaria": ("/api/20240319/sii/carpeta-tributaria", {"rut": rut}),
        "perfil": ("/api/v1.0/company/profile", {"rut": rut}),
        "certificado": ("/api/v1.0/company/certificate", {"rut": rut}),
        "categoria": (f"/api/v2/empresas/{rut}/categoria", {}),
        "actividades": (f"/api/v2/empresas/{rut}/actividades-economicas", {}),
        "socios": ("/api/v1.0/company/socios", {"rut": rut}),
        "representantes": ("/api/v1.0/company/representante", {"rut": rut}),
        "resumen_mensual": ("/api/v1.0/company/consolidated_summaries_month_closed", {"rut": rut}),
        "consolidado": ("/api/v1.0/company/total-consolidated", {"rut": rut, "init_date": fi, "end_date": ff}),
        "docs_venta": ("/api/v1.2/company/list-docs-sales", {"rut_emisor": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "docs_compra": ("/api/v1.2/company/list_docs_purchases", {"rut_deudor": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "clientes": ("/api/v1.0/company/main_customers", {"rut": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "proveedores": ("/api/v1.0/company/main_suppliers", {"rut": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "monto_cedido": ("/api/v1.0/company/monto_cedido", {"rut": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "nc_ventas": ("/api/v1.0/company/percentage_nc_total_sold", {"rut": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "reclamadas_ventas": ("/api/v1.0/company/percentage_claimed_invoices_sale", {"rut": rut, "fecha_inicial": fi, "fecha_final": ff}),
        "monto_pagar_30": ("/api/v1.0/company/monto_pagar", {"rut": rut, "dias": 30}),
        "tgr_deuda": ("/api/v1.0/tgr/debt_certificate", {"rut": rut}),
        "tgr_convenios": ("/api/v1.0/tgr/quotas", {"rut": rut}),
    }
    for periodo in _meses(hasta):
        pedidos[f"boletas_{periodo}"] = ("/api/v1.0/company/boletas_venta", {"rut": rut, "periodo": periodo})

    def pedir(item: Tuple[str, Tuple[str, Dict[str, Any]]]) -> Tuple[str, Any, str]:
        nombre, (ruta, query) = item
        try:
            resp = sesion.get(ruta, **query)
        except ErrorFuente as e:
            return nombre, {"error": e.motivo}, FALLIDA
        if nombre == "certificado":
            resp = _sin_pdf(resp)
        return nombre, resp, CONECTADA if _tiene_datos(resp) else VACIA

    crudo: Dict[str, Any] = {"estado": estado, "enrolada_ahora": enrolada_ahora}
    partes: Dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for nombre, resp, est in pool.map(pedir, pedidos.items()):
            crudo[nombre], partes[nombre] = resp, est

    if all(e == FALLIDA for e in partes.values()):
        return fallida("todas_las_partes_fallaron", crudo, partes=partes, **rango)
    general = CONECTADA if any(e == CONECTADA for e in partes.values()) else VACIA
    return resultado(general, crudo, partes=partes, **rango)
