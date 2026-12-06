"""Obtención de los datos primarios: arma el expediente de una pyme.

Punto de entrada: `armar_expediente`. Con `USE_MOCKS=1` (o `usar_mocks=True`) cada fuente se lee de
`demo/fixtures/pymes/<slug>/<fuente>.json`, con la misma forma que devuelve la fuente real.
"""
from __future__ import annotations

import json
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as TiempoAgotado
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from ..comun import FUENTES, UMBRAL_BENEFICIARIO_FINAL, SinConsentimiento, personas_fapro
from . import croma, erp, fapro, fintoc, payku
from .fuente import CONECTADA, FALLIDA, VACIA, ahora_iso, fallida, resultado
from .http import ClienteHTTP, enmascarar

VERSION_EXPEDIENTE = "1"
MESES = 13
PRESUPUESTO_FUENTE_S = 180  # ARQUITECTURA §1.3: 3 min por fuente
_SESIONES_FAPRO: Dict[str, "fapro.SesionFapro"] = {}  # 12 para las series y 1 para comparar
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
FIXTURES = os.path.join(RAIZ, "demo", "fixtures", "pymes")


@dataclass
class Conexiones:
    """Lo necesario para llamar a cada fuente real. Todo viene del entorno o de la pyme, nunca del código."""
    payku_base_url: str = ""
    payku_token_pyme: str = field(default="", repr=False)
    fapro_email: str = ""
    fapro_password: str = field(default="", repr=False)
    clave_sii: Optional[str] = field(default=None, repr=False)  # solo se reenvía a Fapro para enrolar
    croma_api_key: str = field(default="", repr=False)
    croma_cache: Optional[str] = None
    adaptador_erp: Optional[erp.AdaptadorERP] = None
    fintoc_base_url: str = ""
    fintoc_llave_secreta: str = field(default="", repr=False)
    fintoc_link_token: str = field(default="", repr=False)  # de la pyme, lo deja el widget de Fintoc
    fintoc_cuenta_id: str = ""

    @classmethod
    def desde_entorno(cls, **de_la_pyme: Any) -> "Conexiones":
        return cls(payku_base_url=os.environ.get("PAYKU_BASE_URL", ""),
                   fapro_email=os.environ.get("FAPRO_EMAIL", ""),
                   fapro_password=os.environ.get("FAPRO_PASSWORD", ""),
                   croma_api_key=os.environ.get("CROMA_API_KEY", ""),
                   croma_cache=os.environ.get("CROMA_CACHE"),
                   fintoc_base_url=os.environ.get("FINTOC_BASE_URL", ""),
                   fintoc_llave_secreta=os.environ.get("FINTOC_SECRET_KEY", ""), **de_la_pyme)


def periodo(corte: date) -> Dict[str, date]:
    """Los MESES meses cerrados antes de `corte`."""
    hasta = corte.replace(day=1) - timedelta(days=1)
    a, m = hasta.year, hasta.month - (MESES - 1)
    while m <= 0:
        a, m = a - 1, m + 12
    return {"desde": date(a, m, 1), "hasta": hasta}


def usar_mocks_por_defecto() -> bool:
    return os.environ.get("USE_MOCKS", "1") == "1"


def leer_fixture(slug: str, fuente: str, base: str = FIXTURES) -> Dict[str, Any]:
    ruta = os.path.join(base, slug, f"{fuente.lower()}.json")
    if not os.path.exists(ruta):
        return fallida("sin_fixture", mock=True)
    try:
        with open(ruta, encoding="utf-8") as f:
            datos = json.load(f)
    except (ValueError, UnicodeDecodeError):
        return fallida("fixture_invalido", mock=True)  # 0.5.3: un JSON roto deja la fuente caída, no bota el expediente
    if not isinstance(datos, dict):
        return fallida("fixture_invalido", mock=True)
    datos["mock"] = True
    return datos


def personas_para_croma(razon_social: str, fa: Dict[str, Any], kyc: Dict[str, Any]) -> List[Dict[str, str]]:
    """Razón social, representantes y socios con 10 % o más (umbral UAF)."""
    personas = [{"nombre": razon_social, "rol": "razon_social"}]
    crudo = fa.get("crudo") or {}
    for r in personas_fapro(crudo.get("representantes"), "representantes", "representante"):
        if r["vigente"]:
            personas.append({"nombre": r["nombre"], "rol": "representante"})
    if len(personas) == 1 and (kyc.get("crudo") or {}).get("representante"):
        personas.append({"nombre": kyc["crudo"]["representante"]["nombre"], "rol": "representante"})
    for s in personas_fapro(crudo.get("socios"), "Socios", "socio"):
        if s["vigente"] and (s["pct_capital"] or 0) >= UMBRAL_BENEFICIARIO_FINAL:
            personas.append({"nombre": s["nombre"], "rol": "socio"})
    return personas


def _con_presupuesto(futuro, nombre: str) -> Dict[str, Any]:
    """Una fuente que se pasa del presupuesto o revienta deja el expediente parcial, no lo bota."""
    try:
        return futuro.result(timeout=PRESUPUESTO_FUENTE_S)
    except TiempoAgotado:
        return fallida("timeout_fuente")
    except Exception as e:  # noqa: BLE001 — cualquier error de un cliente o adaptador queda en la fuente
        return fallida(f"error_inesperado:{type(e).__name__}")


def armar_expediente(pyme: Dict[str, str], *, consentimiento: Dict[str, Any],
                     declarado: Optional[Dict[str, Any]] = None, kyc: Optional[Dict[str, Any]] = None,
                     conexiones: Optional[Conexiones] = None, corte: Optional[date] = None,
                     usar_mocks: Optional[bool] = None, fixtures: str = FIXTURES) -> Dict[str, Any]:
    """`pyme`: {rut, razon_social, slug}. `consentimiento`: {alcance: [fuentes], aceptado_en}; solo se
    consultan las fuentes del alcance (un alcance vacío no consulta nada).
    `declarado`: lo que la pyme llenó en pantalla (monto, plazo, destino).
    `kyc`: lo que entrega modules/identidad ({kyc_ok, representante: {rut, nombre}}).
    Con mocks, las fuentes se leen de demo/fixtures/pymes/<slug>/ (slug obligatorio), pero `declarado` y
    `kyc`, si vienen, reemplazan a los del fixture."""
    if not consentimiento or not consentimiento.get("aceptado_en"):
        raise SinConsentimiento("sin consentimiento no se consulta ninguna fuente")
    if "alcance" not in consentimiento:
        raise SinConsentimiento("el consentimiento debe decir qué fuentes acepta (alcance)")
    alcance = set(consentimiento["alcance"])
    desconocidas = alcance - set(FUENTES)
    if desconocidas:
        raise SinConsentimiento(f"fuentes desconocidas en el alcance: {sorted(desconocidas)}")
    corte = corte or date.today()
    rango = periodo(corte)
    mocks = usar_mocks_por_defecto() if usar_mocks is None else usar_mocks
    trace: List[Dict[str, Any]] = []
    fuentes: Dict[str, Any] = {}

    def fuera_de_alcance() -> Dict[str, Any]:
        return resultado(VACIA, motivo="fuera_del_consentimiento", mock=mocks)

    def de_la_pyme(nombre: str, datos: Optional[Dict[str, Any]], motivo: str) -> Dict[str, Any]:
        if nombre not in alcance:
            return fuera_de_alcance()
        return resultado(CONECTADA if datos else VACIA, datos or {}, motivo=None if datos else motivo)

    if mocks:
        if not pyme.get("slug"):
            raise ValueError("con mocks, pyme['slug'] dice qué carpeta de demo/fixtures/pymes leer")
        for f in FUENTES:
            fuentes[f] = leer_fixture(pyme["slug"], f, fixtures) if f in alcance else fuera_de_alcance()
        if declarado is not None:
            fuentes["DEC"] = de_la_pyme("DEC", declarado, "no_declarado")
        if kyc is not None:
            fuentes["KYC"] = de_la_pyme("KYC", kyc, "sin_kyc")
    else:
        cx = conexiones or Conexiones.desde_entorno()
        http = ClienteHTTP(trace)
        fuentes["DEC"] = de_la_pyme("DEC", declarado, "no_declarado")
        fuentes["KYC"] = de_la_pyme("KYC", kyc, "sin_kyc")

        def obtener_erp() -> Dict[str, Any]:
            if "ERP" not in alcance:
                return fuera_de_alcance()
            if not cx.adaptador_erp:
                return resultado(VACIA, motivo="erp_no_conectado")
            return erp.obtener(cx.adaptador_erp, rango["desde"], rango["hasta"])

        def obtener_pk() -> Dict[str, Any]:
            if "PK" not in alcance:
                return fuera_de_alcance()
            if not cx.payku_token_pyme:
                return resultado(VACIA, motivo="payku_no_conectado")
            return payku.obtener(http, cx.payku_base_url, cx.payku_token_pyme, rango["desde"], rango["hasta"])

        def obtener_fa() -> Dict[str, Any]:
            if "FA" not in alcance:
                return fuera_de_alcance()
            if not (cx.fapro_email and cx.fapro_password):
                return fallida("fapro_sin_credenciales_del_equipo")
            sesion = _SESIONES_FAPRO.get(cx.fapro_email)
            if sesion is None:  # un token de 9 h para todo el equipo, no uno por pyme
                sesion = _SESIONES_FAPRO[cx.fapro_email] = fapro.SesionFapro(http, cx.fapro_email, cx.fapro_password)
            sesion.http = http  # el trace de este expediente
            return fapro.obtener(sesion, pyme["rut"], pyme["razon_social"], rango["desde"],
                                 rango["hasta"], cx.clave_sii)

        def obtener_ba() -> Dict[str, Any]:
            if "BA" not in alcance:
                return fuera_de_alcance()
            if not (cx.fintoc_llave_secreta and cx.fintoc_link_token and cx.fintoc_cuenta_id):
                return resultado(VACIA, motivo="banco_no_conectado")
            return fintoc.obtener(http, cx.fintoc_base_url, cx.fintoc_llave_secreta, cx.fintoc_link_token,
                                  cx.fintoc_cuenta_id, rango["desde"], rango["hasta"])

        pool = ThreadPoolExecutor(max_workers=4)
        futuros = {"ERP": pool.submit(obtener_erp), "PK": pool.submit(obtener_pk), "FA": pool.submit(obtener_fa),
                   "BA": pool.submit(obtener_ba)}
        for nombre, futuro in futuros.items():
            fuentes[nombre] = _con_presupuesto(futuro, nombre)
        pool.shutdown(wait=False)  # una fuente colgada no retiene el expediente

        if "CR" not in alcance:
            fuentes["CR"] = fuera_de_alcance()
        elif not cx.croma_api_key:
            fuentes["CR"] = fallida("croma_sin_api_key")
        else:
            personas = personas_para_croma(pyme["razon_social"], fuentes["FA"], fuentes["KYC"])
            try:
                fuentes["CR"] = croma.obtener(http, cx.croma_api_key, personas, croma.CacheCroma(cx.croma_cache))
            except Exception as e:  # noqa: BLE001
                fuentes["CR"] = fallida(f"error_inesperado:{type(e).__name__}")

    return {
        "id": str(uuid.uuid4()),
        "version": VERSION_EXPEDIENTE,
        "creado_en": ahora_iso(),
        "corte": corte.isoformat(),
        "periodo": {"desde": rango["desde"].isoformat(), "hasta": rango["hasta"].isoformat()},
        "pyme": {"rut": pyme["rut"], "razon_social": pyme["razon_social"], "slug": pyme.get("slug")},
        "consentimiento": consentimiento,
        "fuentes": fuentes,
        "trace": [dict(t, url=enmascarar(t["url"])) for t in trace],
    }


__all__ = ["armar_expediente", "Conexiones", "periodo", "personas_para_croma", "FUENTES",
           "CONECTADA", "VACIA", "FALLIDA"]
