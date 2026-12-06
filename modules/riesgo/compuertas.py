"""Capa 2: compuertas duras (MODELO.md §1.2). Si una falla, la pyme queda "sin calificación"
y lo que falta entra a la base de faltantes. Se evalúan las tres para juntar todo lo que falta."""
from __future__ import annotations

from typing import Any, Dict, List, Tuple

from .comun import CONECTADA, VACIA, rut_base
from .faltantes import ALTA, DATO_FALTANTE, fila

MESES_MINIMOS = 6
ID = "identidad_y_socios"


def g1_identidad(n: Dict[str, Any]) -> Tuple[bool, List[Dict[str, Any]], Dict[str, Any]]:
    falt: List[Dict[str, Any]] = []
    kyc_ok = n["kyc"].get("kyc_ok") is True
    if not kyc_ok:
        falt.append(fila("G1-kyc", area=ID, tipo=DATO_FALTANTE, disparador="G1", variable="kyc_ok", severidad=ALTA,
                         pregunta_objetivo="completar la verificación de identidad del representante",
                         fuente="KYC", valor=n["estados"].get("KYC")))
    reps = (n.get("fa") or {}).get("representantes")
    rut_kyc = rut_base(n["kyc"].get("representante_rut"))
    vigente = None
    if reps is None:
        falt.append(fila("G1-representante", area=ID, tipo=DATO_FALTANTE, disparador="G1",
                         variable="representante_vigente", severidad=ALTA,
                         pregunta_objetivo="conectar Fapro con la Clave SII para leer los representantes legales",
                         fuente="FA", valor=(n.get("fa") or {}).get("representantes_estado") or n["estados"].get("FA")))
    else:
        vigente = any(r["vigente"] and rut_base(r["rut"]) == rut_kyc for r in reps)
        if not vigente:
            falt.append(fila("G1-representante", area=ID, tipo=DATO_FALTANTE, disparador="G1",
                             variable="representante_vigente", severidad=ALTA,
                             pregunta_objetivo="quien hizo el KYC no figura como representante vigente en el SII: "
                                               "confirmar quién representa a la empresa",
                             fuente="KYC+FA", valor=len(reps)))
    return kyc_ok and bool(vigente), falt, {"kyc_ok": kyc_ok, "representante_vigente": vigente}


def g2_socios(n: Dict[str, Any]) -> Tuple[bool, List[Dict[str, Any]], Dict[str, Any]]:
    """Socios disponibles = leídos, o confirmado que no hay. Fapro devuelve [] sin error cuando la pyme
    está vinculada solo con certificado digital: eso NO es "no tiene socios"."""
    fa = n.get("fa") or {}
    socios, estado, auth = fa.get("socios"), fa.get("socios_estado"), fa.get("autenticacion")
    if estado == CONECTADA and socios:
        return True, [], {"socios_disponibles": True, "motivo": "leidos"}
    if estado == VACIA and auth == "password":
        return True, [], {"socios_disponibles": True, "motivo": "sin_socios_con_clave_sii"}
    motivo = "vinculada_con_certificado" if auth == "certificate" else (estado or "fapro_sin_datos")
    return False, [fila("G2-socios", area=ID, tipo=DATO_FALTANTE, disparador="G2", variable="socios_disponibles",
                        severidad=ALTA, fuente="FA", valor=motivo,
                        pregunta_objetivo="conectar Fapro con la Clave SII (no con certificado digital) para leer los socios")
                   ], {"socios_disponibles": False, "motivo": motivo}


def g3_historia(n: Dict[str, Any]) -> Tuple[bool, List[Dict[str, Any]], Dict[str, Any]]:
    meses = n["meses_con_datos"]
    verificable = bool((n.get("pk") or {}).get("meses_con_cobros", 0) >= MESES_MINIMOS
                       or (n.get("fa") or {}).get("meses_con_ventas", 0) >= MESES_MINIMOS)
    falt = []
    if meses < MESES_MINIMOS:
        falt.append(fila("G3-meses", area="flujo_de_caja", tipo=DATO_FALTANTE, disparador="G3",
                         variable="meses_con_datos", severidad=ALTA, fuente="PK/FA/ERP", valor=meses, accionable=False,
                         pregunta_objetivo=f"se necesitan al menos {MESES_MINIMOS} meses de ventas; "
                                           "conectar más historia o esperar"))
    if not verificable:
        falt.append(fila("G3-verificable", area="flujo_de_caja", tipo=DATO_FALTANTE, disparador="G3",
                         variable="ventas_verificables", severidad=ALTA, fuente="PK/FA",
                         valor={"PK": n["estados"].get("PK"), "FA": n["estados"].get("FA")},
                         pregunta_objetivo="conectar Payku o Fapro: las ventas deben venir de un tercero, no solo del ERP"))
    return meses >= MESES_MINIMOS and verificable, falt, {"meses_con_datos": meses, "ventas_verificables": verificable}


def evaluar(n: Dict[str, Any]) -> Dict[str, Any]:
    resultado: Dict[str, Any] = {"pasa": True, "detalle": {}, "faltantes": []}
    for nombre, g in (("G1", g1_identidad), ("G2", g2_socios), ("G3", g3_historia)):
        ok, falt, detalle = g(n)
        resultado["detalle"][nombre] = dict(detalle, pasa=ok)
        resultado["faltantes"].extend(falt)
        resultado["pasa"] = resultado["pasa"] and ok
    return resultado
