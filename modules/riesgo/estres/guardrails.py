"""Prototipo de guardrails de notificación, FUERA del modelo (no cambia evaluar_pyme ni el contrato con Danilo).

    avisos = revisar(expediente)                 # antes de evaluar
    avisos += revisar_respuestas(evaluacion, respuestas)

Cada aviso: {id: GR-xx, severidad: bloquear|advertir|informar, destinatario: analista|pyme|equipo, fuente, campo,
mensaje, evidencia}. Ninguna regla lanza: si una revisión falla, devuelve un aviso GR-00 (el guardrail no tumba nada).
Se diseñó con G01–G09 y se valida con G10 (ver guardrails.md).
"""
from __future__ import annotations

import re
from collections import Counter
from datetime import date
from typing import Any, Dict, List, Optional

ORDEN = {"ninguno": 0, "informar": 1, "advertir": 2, "bloquear": 3}
FUENTES = ("DEC", "KYC", "ERP", "PK", "FA", "CR", "BA")
_NUM = re.compile(r"^-?\d+(\.\d+)?$")


def _a(sev, gid, fuente, campo, mensaje, evidencia=None, dest="analista"):
    return {"id": gid, "severidad": sev, "destinatario": dest, "fuente": fuente, "campo": campo, "mensaje": mensaje,
            "evidencia": evidencia}


def nivel(avisos: List[Dict[str, Any]]) -> str:
    return max((a["severidad"] for a in avisos), key=lambda s: ORDEN[s], default="ninguno")


def _mes(x: Any) -> Optional[str]:
    t = str(x or "").strip()
    if len(t) == 6 and t.isdigit():
        return f"{t[:4]}-{t[4:]}"
    if len(t) >= 7 and t[4] == "-" and t[:4].isdigit() and t[5:7].isdigit():
        return t[:7]
    return None


def _monto_raro(v: Any) -> bool:
    """Montos que a_clp lee mal o no lee: texto con separadores, no numérico, infinito."""
    if v is None or isinstance(v, bool):
        return v is not None
    if isinstance(v, (int, float)):
        return v != v or v in (float("inf"), float("-inf"))
    t = str(v).strip()
    return not _NUM.match(t) or ("." in t and len(t.split(".")[-1]) == 3)


def _rut(x: Any) -> str:
    return re.sub(r"[^0-9K]", "", str(x or "").upper())


def _crudo(exp, f):
    c = ((exp.get("fuentes") or {}).get(f) or {}).get("crudo")
    return c if isinstance(c, dict) else {}


def _data(resp, *llaves):
    d = resp.get("data") if isinstance(resp, dict) else None
    for k in llaves:
        d = d.get(k) if isinstance(d, dict) else None
    return d


def revisar(exp: Dict[str, Any]) -> List[Dict[str, Any]]:
    av: List[Dict[str, Any]] = []
    for regla in (_fuentes, _dec, _identidad, _ventana_y_fechas, _formatos, _duplicados, _valores, _volumen,
                  _coherencia):
        try:
            av += regla(exp)
        except Exception as e:  # noqa: BLE001 — un guardrail nunca tumba la evaluación
            av.append(_a("advertir", "GR-00", None, regla.__name__, f"no se pudo revisar: {type(e).__name__}", str(e)[:120]))
    return av


def _fuentes(exp):
    av = []
    fu = exp.get("fuentes") or {}
    alcance = set((exp.get("consentimiento") or {}).get("alcance") or FUENTES)
    est = {f: (fu.get(f) or {}).get("estado") for f in FUENTES}
    for f in FUENTES:
        e = est[f]
        if e not in ("conectada", "vacia", "fallida"):
            av.append(_a("advertir", "GR-01", f, "estado", f"estado desconocido {e!r}"))
            continue
        if e == "conectada" and not (fu.get(f) or {}).get("crudo"):
            av.append(_a("advertir", "GR-01", f, "crudo", "conectada pero sin datos"))
        if e != "conectada":
            motivo = (fu.get(f) or {}).get("motivo")
            fuera = f not in alcance or motivo == "fuera_del_consentimiento"
            sev = "bloquear" if f in ("FA", "KYC") else "advertir"
            msg = f"{f} {'no autorizada por la pyme' if fuera else e} ({motivo})"
            if f in ("ERP", "PK", "BA", "CR") and fuera:
                msg += ": la nota no debe subir por esconderla"
            av.append(_a(sev, "GR-02", f, "estado", msg, motivo, dest="pyme" if fuera else "equipo"))
    if est["PK"] != "conectada" and est["BA"] != "conectada":
        av.append(_a("bloquear", "GR-03", "PK+BA", None, "ninguna fuente de cobros: no hay flujo verificable"))
    if est["ERP"] != "conectada" and est["BA"] != "conectada":
        av.append(_a("advertir", "GR-03", "ERP+BA", None, "sin ERP ni banco: no hay flujo de caja para el DSCR"))
    fa = fu.get("FA") or {}
    vacias = [k for k, v in (fa.get("partes") or {}).items() if v != "conectada" and not k.startswith(("boletas_", "tgr_", "docs_venta"))]
    if est["FA"] == "conectada" and (not fa.get("partes") or len(vacias) >= 3):
        av.append(_a("advertir", "GR-04", "FA", "partes", f"SII con partes vacías o sin estado: {sorted(vacias)[:6]}"))
    cr = _crudo(exp, "CR")
    nc = [b.get("tipo") for b in cr.get("busquedas") or [] if b.get("estado") not in ("consultada", "cache")]
    if nc:
        av.append(_a("advertir", "GR-04", "CR", "busquedas", f"{len(nc)} búsquedas de Croma sin consultar"))
    if _crudo(exp, "BA").get("truncado"):
        av.append(_a("advertir", "GR-04", "BA", "truncado", "el banco vino truncado: faltan movimientos"))
    return av


def _dec(exp):
    av = []
    dec = _crudo(exp, "DEC")
    m, p = dec.get("monto_solicitado"), dec.get("plazo_meses")
    if (exp.get("fuentes") or {}).get("DEC", {}).get("estado") == "conectada":
        if m in (None, ""):
            av.append(_a("advertir", "GR-05", "DEC", "monto_solicitado",
                         "sin monto no hay capacidad de pago verificable (ni DSCR ni tope)", dest="pyme"))
        if p in (None, ""):
            av.append(_a("advertir", "GR-05", "DEC", "plazo_meses", "sin plazo no hay cuota", dest="pyme"))
        if p is not None and not isinstance(p, int):
            av.append(_a("advertir", "GR-06", "DEC", "plazo_meses", f"plazo con tipo {type(p).__name__}: {p!r}"))
        elif isinstance(p, int) and not 3 <= p <= 120:
            av.append(_a("advertir", "GR-09", "DEC", "plazo_meses", f"plazo implausible: {p}"))
        if m is not None and _monto_raro(m):
            av.append(_a("advertir", "GR-06", "DEC", "monto_solicitado", f"monto con formato ambiguo: {m!r}"))
        elif isinstance(m, (int, float)) and m <= 0:
            av.append(_a("bloquear", "GR-09", "DEC", "monto_solicitado", f"monto {m} no positivo", dest="pyme"))
        if "cuotas_vigentes_mes" not in dec:
            av.append(_a("informar", "GR-05", "DEC", "cuotas_vigentes_mes", "no declaró cuotas vigentes: se infieren del ERP"))
    kyc = _crudo(exp, "KYC")
    if kyc and not isinstance(kyc.get("kyc_ok"), bool):
        av.append(_a("advertir", "GR-06", "KYC", "kyc_ok", f"kyc_ok no es booleano: {kyc.get('kyc_ok')!r}"))
    return av


def _identidad(exp):
    av = []
    rp = _rut((exp.get("pyme") or {}).get("rut"))
    otros = {"FA": _rut((_data(_crudo(exp, "FA").get("perfil"), "company") or {}).get("rut")),
             "ERP": _rut((_crudo(exp, "ERP").get("empresa") or {}).get("id_fiscal"))}
    for f, r in otros.items():
        if r and rp and r != rp:
            av.append(_a("bloquear", "GR-10", f, "rut", f"el RUT de {f} ({r}) no es el de la pyme ({rp})"))
    if rp and len(rp) > 1 and not _dv_ok(rp):
        av.append(_a("advertir", "GR-10", "pyme", "rut", "RUT con dígito verificador inválido"))
    ba = _crudo(exp, "BA")
    monedas = {str(c.get("currency")) for c in ba.get("cuentas") or []} | \
              {str(m.get("currency")) for m in (ba.get("movimientos") or [])[:200] if m.get("currency")}
    if monedas - {"CLP", "None"}:
        av.append(_a("advertir", "GR-10", "BA", "currency", f"cuenta en {sorted(monedas - {'CLP'})}: los montos no son CLP"))
    rep = _rut(((_crudo(exp, "KYC").get("representante")) or {}).get("rut"))
    reps = {_rut(f"{x.get('rut_representante')}{x.get('dv_representante')}")
            for x in _data(_crudo(exp, "FA").get("representantes"), "representantes") or []}
    if not rep and _crudo(exp, "KYC"):
        av.append(_a("advertir", "GR-10", "KYC", "representante", "KYC sin RUT del representante"))
    elif rep and reps and rep not in reps:
        av.append(_a("advertir", "GR-10", "KYC", "representante", "el representante del KYC no figura en el SII"))
    socios = _data(_crudo(exp, "FA").get("socios"), "Socios") or []
    if socios:
        try:
            tot = sum(float(s.get("porcentaje_capital") or 0) for s in socios)
            if not 95 <= tot <= 105:
                av.append(_a("advertir", "GR-09", "FA", "socios", f"los socios suman {tot:.0f} %"))
        except (TypeError, ValueError):
            av.append(_a("advertir", "GR-06", "FA", "socios", "porcentaje de socios ilegible"))
    return av


def _dv_ok(r: str) -> bool:
    cuerpo, d = r[:-1], r[-1]
    if not cuerpo.isdigit():
        return False
    s, m = 0, 2
    for c in reversed(cuerpo):
        s += int(c) * m
        m = 2 if m == 7 else m + 1
    x = 11 - s % 11
    return d == ("0" if x == 11 else "K" if x == 10 else str(x))


def _fechas(exp):
    pk, erp, ba = _crudo(exp, "PK"), _crudo(exp, "ERP"), _crudo(exp, "BA")
    yield "PK", [t.get("created_at") for t in pk.get("transacciones") or []]
    yield "ERP", [x.get("fecha") for x in (erp.get("movimientos") or []) + (erp.get("documentos") or [])]
    yield "BA", [x.get("post_date") or x.get("transaction_date") for x in ba.get("movimientos") or []]


def _ventana_y_fechas(exp):
    av = []
    corte = str(exp.get("corte") or "2026-12-06")[:10]
    desde = str((exp.get("periodo") or {}).get("desde") or "2025-11-01")[:7]
    meses_por_fuente = {}
    for f, fechas in _fechas(exp):
        if not fechas:
            continue
        malas = [x for x in fechas if _mes(x) is None]
        if malas:
            av.append(_a("advertir", "GR-06", f, "fecha", f"{len(malas)} fechas que el modelo no lee (p. ej. {malas[0]!r})"))
        futuras = [x for x in fechas if _mes(x) and str(x)[:10] >= corte]
        if futuras:
            av.append(_a("advertir", "GR-07", f, "fecha", f"{len(futuras)} registros en o después del corte"))
        ms = sorted({_mes(x) for x in fechas if _mes(x) and desde <= _mes(x) < corte[:7]})
        meses_por_fuente[f] = ms
        if ms:
            todos = _rango(ms[0], ms[-1])
            hueco = [m for m in todos if m not in ms]
            if hueco:
                av.append(_a("advertir", "GR-08", f, "meses", f"meses sin datos en medio de la historia: {hueco}"))
    largos = [len(v) for v in meses_por_fuente.values() if v]
    if largos and max(largos) < 6:
        av.append(_a("advertir", "GR-08", "varias", "meses", f"historia de {max(largos)} meses (< 6)", dest="pyme"))
    elif largos and max(largos) < 12:
        av.append(_a("informar", "GR-08", "varias", "meses", f"historia de {max(largos)} meses (< 12)"))
    inicios = {f: v[0] for f, v in meses_por_fuente.items() if v}
    if len(set(inicios.values())) > 1 and max(largos) >= 6:
        orden = sorted(inicios.values())
        if _dist(orden[0], orden[-1]) >= 3:
            av.append(_a("advertir", "GR-08", "varias", "ventana", f"las fuentes parten en meses distintos: {inicios}"))
    inicio = (_data(_crudo(exp, "FA").get("perfil"), "company") or {}).get("start_activities_date")
    if inicio and str(inicio)[:10] > corte:
        av.append(_a("advertir", "GR-09", "FA", "start_activities_date", f"inicio de actividades en el futuro: {inicio}"))
    return av


def _rango(a, b):
    out, (y, m) = [], (int(a[:4]), int(a[5:7]))
    while f"{y}-{m:02d}" <= b:
        out.append(f"{y}-{m:02d}")
        y, m = (y + (m == 12), m % 12 + 1)
    return out


def _dist(a, b):
    return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])


def _formatos(exp):
    av = []
    pk, erp, ba, fa = _crudo(exp, "PK"), _crudo(exp, "ERP"), _crudo(exp, "BA"), _crudo(exp, "FA")
    grupos = {"PK": [t.get("amount") for t in pk.get("transacciones") or []],
              "ERP": [x.get("monto") for x in erp.get("movimientos") or []] + [x.get("neto") for x in erp.get("documentos") or []],
              "BA": [x.get("amount") for x in ba.get("movimientos") or []],
              "FA": [x.get("total_neto") for x in _data(fa.get("resumen_mensual"), "data") or []]}
    for f, vals in grupos.items():
        raros = [v for v in vals if _monto_raro(v) and not (isinstance(v, str) and _NUM.match(v.strip() or "x")
                                                          and "." not in v)]
        if raros:
            av.append(_a("advertir", "GR-06", f, "monto", f"{len(raros)} montos con formato ambiguo (p. ej. {raros[0]!r})"))
    estados = Counter(str(t.get("status")) for t in pk.get("transacciones") or [])
    raros = set(estados) - {"success", "rejected", "failed", "pending", "expired"}
    if raros:
        av.append(_a("informar", "GR-11", "PK", "status", f"estados desconocidos de Payku: {sorted(raros)}"))
    n = sum(estados.values())
    if n and estados.get("success", 0) == 0:
        av.append(_a("advertir", "GR-11", "PK", "status", "ninguna transacción exitosa en Payku"))
    nul = [t.get("nullify") for t in pk.get("transacciones") or [] if t.get("nullify") is not None]
    if any(not isinstance(x, dict) for x in nul):
        av.append(_a("advertir", "GR-06", "PK", "nullify", "anulaciones con forma inesperada"))
    tipos = Counter(str(d.get("tipo")) for d in erp.get("documentos") or [])
    if set(tipos) - {"venta", "compra", "nota_credito", "nota_debito"}:
        av.append(_a("advertir", "GR-06", "ERP", "tipo", f"tipos de documento desconocidos: {sorted(set(tipos) - {'venta','compra','nota_credito','nota_debito'})}"))
    pend = sum(1 for m in ba.get("movimientos") or [] if m.get("pending"))
    if pend:
        av.append(_a("informar", "GR-11", "BA", "pending", f"{pend} movimientos pendientes (no cuentan)"))
    return av


def _duplicados(exp):
    av = []
    pk, erp, ba = _crudo(exp, "PK"), _crudo(exp, "ERP"), _crudo(exp, "BA")
    checks = {"PK": [t.get("id") for t in pk.get("transacciones") or []],
              "ERP": [d.get("id") for d in erp.get("documentos") or []],
              "BA": [m.get("id") for m in ba.get("movimientos") or []]}
    for f, ids in checks.items():
        rep = [k for k, c in Counter(i for i in ids if i is not None).items() if c > 1]
        if rep:
            av.append(_a("advertir", "GR-12", f, "id", f"{len(rep)} registros con id repetido: se cuentan dos veces"))
    firmas = Counter((m.get("fecha"), m.get("monto"), m.get("concepto")) for m in erp.get("movimientos") or [])
    rep = sum(c - 1 for c in firmas.values() if c > 1)
    if rep:
        av.append(_a("advertir", "GR-12", "ERP", "movimientos", f"{rep} movimientos idénticos repetidos"))
    filas = Counter((x.get("operacion"), x.get("periodo")) for x in _data(_crudo(exp, "FA").get("resumen_mensual"), "data") or [])
    if any(c > 1 for c in filas.values()):
        av.append(_a("advertir", "GR-12", "FA", "resumen_mensual", "filas del SII repetidas por mes"))
    return av


def _ventas_mes(exp) -> Dict[str, float]:
    out: Dict[str, float] = {}
    fa = _crudo(exp, "FA")
    for x in _data(fa.get("resumen_mensual"), "data") or []:
        if x.get("operacion") == "VENTA" and _mes(x.get("periodo")):
            try:
                out[_mes(x["periodo"])] = out.get(_mes(x["periodo"]), 0) + float(x.get("total_neto") or 0)
            except (TypeError, ValueError):
                pass
    for k, v in fa.items():
        if k.startswith("boletas_") and isinstance(v, dict):
            for x in v.get("data") or []:
                try:
                    m = _mes(x.get("periodo"))
                    out[m] = out.get(m, 0) + float(x.get("monto_neto") or 0)
                except (TypeError, ValueError):
                    pass
    return out


def _valores(exp):
    av = []
    v = _ventas_mes(exp)
    vals = [x for x in v.values() if x is not None]
    if vals and min(vals) < 0:
        av.append(_a("bloquear", "GR-09", "FA", "ventas", "ventas declaradas negativas"))
    if vals and len(vals) >= 6 and len(set(round(x) for x in vals)) == 1:
        av.append(_a("informar", "GR-09", "FA", "ventas", "ventas idénticas todos los meses"))
    if vals and max(vals) <= 0:
        av.append(_a("advertir", "GR-09", "FA", "ventas", "sin ventas declaradas en el SII"))
    media = sum(x for x in vals if x > 0) / max(1, sum(1 for x in vals if x > 0)) if vals else 0
    dec = _crudo(exp, "DEC")
    m = dec.get("monto_solicitado")
    if isinstance(m, (int, float)) and media > 0:
        if m > 60 * media:
            av.append(_a("advertir", "GR-09", "DEC", "monto_solicitado", f"monto de {m / media:.0f} meses de venta"))
        elif 0 < m < 0.01 * media:
            av.append(_a("advertir", "GR-09", "DEC", "monto_solicitado", f"monto ínfimo ({m} CLP)"))
    cv = dec.get("cuotas_vigentes_mes")
    if isinstance(cv, (int, float)) and media > 0 and cv > media:
        av.append(_a("advertir", "GR-09", "DEC", "cuotas_vigentes_mes", "cuotas vigentes mayores que las ventas del mes"))
    if vals and media > 0 and max(vals) > 8 * media:
        av.append(_a("informar", "GR-09", "FA", "ventas", "un mes con ventas muy por sobre el promedio"))
    saldos = [(c.get("balance") or {}).get("current") for c in _crudo(exp, "BA").get("cuentas") or []]
    if any(isinstance(s, (int, float)) and media and s < -3 * media for s in saldos):
        av.append(_a("advertir", "GR-09", "BA", "saldo", "saldo bancario muy negativo"))
    docs = _crudo(exp, "ERP").get("documentos") or []
    ven = sum(float(d.get("neto") or 0) for d in docs if d.get("tipo") == "venta" and not _monto_raro(d.get("neto")))
    costo = sum(float(d.get("costo") or 0) for d in docs if d.get("tipo") == "venta" and not _monto_raro(d.get("costo")))
    if ven > 0 and costo > 1.05 * ven:
        av.append(_a("informar", "GR-09", "ERP", "costo", "costo de venta mayor que las ventas"))
    return av


def _volumen(exp):
    n = len(_crudo(exp, "PK").get("transacciones") or []) + len(_crudo(exp, "BA").get("movimientos") or []) + \
        len(_crudo(exp, "ERP").get("documentos") or [])
    return [_a("informar", "GR-13", "varias", None, f"volumen alto: {n} registros")] if n > 15000 else []


def _coherencia(exp):
    """Flujo del ERP contra el del banco (misma ventana): si difieren mucho, el DSCR depende de cuál se usa."""
    erp, ba = _crudo(exp, "ERP"), _crudo(exp, "BA")
    if not erp.get("movimientos") or not ba.get("movimientos"):
        return []
    propio = _rut((exp.get("pyme") or {}).get("rut"))
    fe: Dict[str, float] = {}
    fb: Dict[str, float] = {}
    for m in erp["movimientos"]:
        if _mes(m.get("fecha")) and m.get("monto") is not None and not _monto_raro(m.get("monto")):
            fe[_mes(m["fecha"])] = fe.get(_mes(m["fecha"]), 0) + float(m["monto"])
    for m in ba["movimientos"]:
        mm = _mes(m.get("post_date") or m.get("transaction_date"))
        if not mm or m.get("pending") or m.get("amount") is None or _monto_raro(m.get("amount")):
            continue
        a = float(m["amount"])
        otra = (m.get("sender_account") if a >= 0 else m.get("recipient_account")) or {}
        if propio and _rut(otra.get("holder_id")) == propio:
            continue
        if a >= 0 and re.search(r"pr[eé]stamo|desembolso|cr[eé]dito", str(m.get("description") or ""), re.I):
            continue
        fb[mm] = fb.get(mm, 0) + a
    comunes = sorted(set(fe) & set(fb))
    if len(comunes) < 3:
        return []
    se, sb = sum(fe[m] for m in comunes) / len(comunes), sum(fb[m] for m in comunes) / len(comunes)
    # La diferencia se mide contra los ingresos del ERP, no contra el flujo neto: el neto puede estar cerca de 0 y
    # cualquier diferencia chica parecía enorme (113 de 250 sets limpios avisaban con el umbral anterior).
    ing: Dict[str, float] = {}
    for m in erp["movimientos"]:
        mm = _mes(m.get("fecha"))
        if mm in comunes and m.get("monto") is not None and not _monto_raro(m.get("monto")) and float(m["monto"]) > 0:
            ing[mm] = ing.get(mm, 0) + float(m["monto"])
    base_ = max(sum(ing.values()) / len(comunes), abs(se), abs(sb), 1)
    if abs(se - sb) / base_ > 0.05:
        return [_a("advertir", "GR-14", "ERP+BA", "flujo_mes",
                   f"el ERP y el banco no cuentan el mismo flujo ({se:,.0f} contra {sb:,.0f} al mes): el DSCR cambia "
                   f"según la fuente; revisar deuda o movimientos que solo están en una")]
    return []


def revisar_respuestas(evaluacion: Optional[Dict[str, Any]], respuestas: Any) -> List[Dict[str, Any]]:
    av = []
    try:
        if not isinstance(respuestas, list):
            return [_a("advertir", "GR-15", "respuestas", None, "las respuestas no son una lista")]
        if not respuestas:
            return [_a("informar", "GR-15", "respuestas", None, "entrevista sin respuestas")]
        filas = {f.get("id"): f for f in (evaluacion or {}).get("faltantes") or []}
        ids = [r.get("id") if isinstance(r, dict) else None for r in respuestas]
        dup = [k for k, c in Counter(ids).items() if c > 1]
        if dup:
            av.append(_a("advertir", "GR-15", "respuestas", "id", f"ids repetidos: {dup[:5]}"))
        desconocidos = [i for i in ids if filas and i not in filas]
        if desconocidos:
            av.append(_a("advertir", "GR-15", "respuestas", "id", f"{len(desconocidos)} respuestas a filas que no existen"))
        for r in respuestas:
            if not isinstance(r, dict):
                av.append(_a("advertir", "GR-15", "respuestas", None, "respuesta que no es objeto"))
                continue
            if r.get("estado") not in ("explicada", "contradicha", "sin_respuesta", "dato_aportado"):
                av.append(_a("bloquear", "GR-15", "respuestas", "estado", f"estado inválido {r.get('estado')!r}"))
            if r.get("estado") == "dato_aportado" and not r.get("datos"):
                av.append(_a("advertir", "GR-15", "respuestas", "datos", f"{r.get('id')}: dato aportado sin datos"))
            for k, v in (r.get("datos") or {}).items() if isinstance(r.get("datos"), dict) else []:
                if k in ("monto_solicitado", "deuda_financiera", "cuotas_vigentes_mes", "garantia_valor", "plazo_meses"):
                    if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0:
                        av.append(_a("advertir", "GR-15", "respuestas", k, f"dato aportado inválido: {v!r}"))
            if len(str(r.get("resumen") or "")) > 5000:
                av.append(_a("informar", "GR-15", "respuestas", "resumen", "resumen de más de 5.000 caracteres"))
            f = filas.get(r.get("id")) or {}
            if str(f.get("disparador", "")).startswith("G"):
                av.append(_a("advertir", "GR-15", "respuestas", "id", "respuesta a una compuerta (no se pregunta)"))
    except Exception as e:  # noqa: BLE001
        av.append(_a("advertir", "GR-00", "respuestas", None, f"no se pudo revisar: {type(e).__name__}"))
    return av
