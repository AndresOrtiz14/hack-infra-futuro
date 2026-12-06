"""Pasos 8, 8b y 9 de MODELO.md: después de la entrevista.

- `aplicar_respuestas(evaluacion, respuestas, *, expediente=None, scorecards=None)`:
  1. marca cada fila de la base con su estado nuevo (las que no vienen quedan `sin_respuesta`);
  2. si hay `dato_aportado` con `datos` y viene el expediente, mezcla los datos en la fuente DEC y reevalúa;
  3. revisión "¿datos recopilados satisfactoriamente?" con las 4 condiciones de §8: si falla, el perfil se
     rechaza con una justificación armada desde la base (no texto libre) y no va al banco;
  4. si pasa, segunda calificación (§8b: explica, no borra) con referencias CMF y pérdida esperada, y filtro de
     calidad (§9). La ficha del banco suma 5 C, indicadores estándar, CMF, pérdida esperada y estrés; el informe
     de la pyme suma la sensibilidad de la PI estándar de la CMF como texto accionable.
- `filtro(evaluacion2)`: verificada y completa, de cualquier tramo.

Factores en scorecards.json["entrevista"]. Función pura: el expediente que llega no se modifica.
"""
from __future__ import annotations

import copy
from typing import Any, Dict, List, Optional

from . import calificacion
from .comun import CONECTADA
from .evaluar import SCORECARDS, evaluar_pyme
from .faltantes import castigo_base, es_alta, ordenar
from .normalizar import a_clp, a_meses

ESTADOS_RESPUESTA = ("explicada", "contradicha", "sin_respuesta", "dato_aportado")
ABIERTOS = ("abierta", "sin_respuesta", "contradicha")
COMPUERTAS = ("G1", "G2", "G3")
CONDICIONES = {
    1: "1. ninguna fila de severidad alta queda abierta ni sin respuesta",
    2: "2. T11 en dato_aportado: monto, plazo y destino de los fondos",
    3: "3. ninguna fila de severidad alta quedó contradicha",
    4: "4. las compuertas siguen pasando con los datos nuevos",
}


def _validar(respuestas: List[Dict[str, Any]]):
    """`(por_id, duplicadas)`. 0.5.3: con un id repetido vale la primera respuesta y las otras se ignoran con aviso
    (antes ganaba la última, y una respuesta posterior podía tapar una contradicción)."""
    por_id: Dict[str, Dict[str, Any]] = {}
    duplicadas: List[str] = []
    for r in respuestas or []:
        if not isinstance(r, dict) or not r.get("id"):
            raise ValueError(f"respuesta sin id: {r!r}")
        if r.get("estado") not in ESTADOS_RESPUESTA:
            raise ValueError(f"{r['id']}: estado inválido {r.get('estado')!r}; usar uno de {ESTADOS_RESPUESTA}")
        if str(r["id"]) in por_id:
            duplicadas.append(str(r["id"]))
            continue
        por_id[str(r["id"])] = r
    return por_id, duplicadas


DATOS_MONTO = ("monto_solicitado", "deuda_financiera", "cuotas_vigentes_mes", "garantia_valor")
DATOS_TEXTO = ("destino_fondos", "garantia_tipo")


def _limpiar_datos(datos: Any, cfg: Dict[str, Any]):
    """0.5.3: solo los datos conocidos y con valores posibles. `(limpios, avisos)`. Un monto, un plazo o unas
    cuotas absurdas ya no levantan el tope de capacidad de pago: se descartan y se avisa."""
    lim = (cfg.get("entrevista") or {}).get("limites_datos") or {}
    plazo_max, monto_min = lim.get("plazo_meses_max", 120), lim.get("monto_solicitado_min", 500000)
    limpios: Dict[str, Any] = {}
    avisos: List[str] = []
    if not isinstance(datos, dict):
        return limpios, ["datos aportados que no son un objeto: se ignoran"]
    for k, v in datos.items():
        if k == "plazo_meses":
            x = a_meses(v)
            if x is None or x > plazo_max:
                avisos.append(f"plazo_meses aportado inválido ({v!r}; entre 1 y {plazo_max}): se ignora")
                continue
        elif k in DATOS_MONTO:
            x = a_clp(v)
            if x is None or x < 0 or (k == "monto_solicitado" and x < monto_min):
                avisos.append(f"{k} aportado inválido ({v!r}): se ignora")
                continue
        elif k in DATOS_TEXTO:
            if not isinstance(v, str) or not v.strip():
                avisos.append(f"{k} aportado vacío o no es texto: se ignora")
                continue
            x = v.strip()[:200]
        else:
            avisos.append(f"dato aportado desconocido {k!r}: se ignora")
            continue
        limpios[k] = x
    return limpios, avisos


def _reevaluar(expediente: Dict[str, Any], datos: Dict[str, Any], scorecards: Optional[Dict[str, Any]]):
    exp = copy.deepcopy(expediente)
    dec = exp["fuentes"].setdefault("DEC", {"partes": {}})
    crudo = dict(dec.get("crudo") or {})
    crudo.update(datos)
    dec.update(estado=CONECTADA, motivo=None, crudo=crudo)
    return evaluar_pyme(exp, scorecards)


def _marcar(evaluacion, ev, por_id, recalculada) -> List[Dict[str, Any]]:
    """Filas con su estado nuevo y `resumen`. Si se reevaluó, las filas salen de la evaluación nueva."""
    ids_antes = {f["id"] for f in evaluacion["faltantes"]}
    ids_ahora = {f["id"] for f in ev["faltantes"]}
    filas = []
    for f in copy.deepcopy(ev["faltantes"]):
        r = por_id.get(f["id"])
        if r is None:
            if f["id"] in ids_antes:
                f.update(estado="sin_respuesta", resumen=None)
            else:  # apareció al recalcular con los datos aportados (p. ej. T10 al conocer la cuota)
                f.update(estado="abierta", resumen="fila nueva al recalcular con los datos aportados")
        elif r["estado"] == "dato_aportado" and recalculada:
            f.update(estado="sin_respuesta", resumen=(r.get("resumen") or "") +
                     " [el dato aportado no alcanzó para cerrar la fila]")
        else:
            f.update(estado=r["estado"], resumen=r.get("resumen"))
        filas.append(f)
    if recalculada:  # filas que se cerraron al recalcular
        for f in evaluacion["faltantes"]:
            if f["id"] not in ids_ahora:
                r = por_id.get(f["id"]) or {}
                filas.append(dict(copy.deepcopy(f), estado="dato_aportado",
                                  resumen=r.get("resumen") or "se cerró al recalcular con los datos aportados"))
    return filas


def _castigos(filas: List[Dict[str, Any]], areas: List[Dict[str, Any]], cfg: Dict[str, Any]) -> None:
    """§8b: explicada recupera una parte del castigo, contradicha lo sube, dato_aportado lo cierra.
    Lo verificado por terceros (`no_cambian`) mantiene su castigo."""
    e = cfg["entrevista"]
    con_puntaje = {a["area"] for a in areas if a["puntaje"] is not None}
    for f in filas:
        base = castigo_base(f, cfg)
        if base is None or f["area"] not in con_puntaje:
            f["impacto_inicial"] = f["impacto_puntos"] = None
            continue
        if f["disparador"] in e["no_cambian"]:
            c = base
        elif f["estado"] == "explicada":
            c = base * (1 - e["explicada_recupera"])
        elif f["estado"] == "contradicha":
            c = base * (1 + e["contradicha_sube"])
        elif f["estado"] == "dato_aportado":
            c = 0.0
        else:
            c = base
        f["impacto_inicial"], f["impacto_puntos"] = -base, -round(c, 2)


def revisar(filas: List[Dict[str, Any]], compuertas: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Las 4 condiciones de §8 (literal). Devuelve la justificación: una entrada por fila que la incumple."""
    just = []

    def anotar(cond: int, f: Dict[str, Any], que: str) -> None:
        just.append({"condicion": CONDICIONES[cond], "fila_id": f["id"], "area": f["area"], "variable": f["variable"],
                     "evidencia": f["evidencia"], "estado": f["estado"], "que_aportar": que})

    for f in filas:
        if f["disparador"] in COMPUERTAS:
            continue  # van en la condición 4
        if f["disparador"] == "T11":
            if f["estado"] != "dato_aportado":
                anotar(2, f, "declarar el monto solicitado, el plazo en meses y el destino de los fondos")
            continue
        if es_alta(f) and f["estado"] in ("abierta", "sin_respuesta"):
            anotar(1, f, "responder en la entrevista: " + f["pregunta_objetivo"])
        elif es_alta(f) and f["estado"] == "contradicha":
            anotar(3, f, "la respuesta contradice los datos; aportar respaldo (documentos o una fuente conectada) "
                         "para: " + f["pregunta_objetivo"])
    caidas = [g for g, d in compuertas.items() if not d.get("pasa")]
    for f in filas:
        if f["disparador"] in caidas:
            anotar(4, f, f["pregunta_objetivo"])
    for g in caidas:
        if not any(f["disparador"] == g for f in filas):
            anotar(4, {"id": g, "area": None, "variable": None, "evidencia": compuertas[g], "estado": "abierta"},
                   "volver a conectar las fuentes que alimentan la compuerta " + g)
    return just


def filtro(evaluacion2: Dict[str, Any], cfg: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """§9: compuertas en verde, sin filas altas abiertas, sin respuesta o contradichas, fuentes requeridas
    conectadas y, desde 0.5.0, al menos una de cada grupo (Payku o el banco). Pasan pymes de cualquier tramo."""
    cfg = cfg or SCORECARDS
    motivos = []
    if evaluacion2.get("estado") == "rechazado":
        motivos.append("perfil rechazado en la revisión de la entrevista")
    caidas = [g for g, d in (evaluacion2.get("compuertas") or {}).items() if not d.get("pasa")]
    if caidas:
        motivos.append("compuertas caídas: " + ", ".join(caidas))
    for f in evaluacion2.get("faltantes") or []:
        if es_alta(f) and f.get("estado") in ABIERTOS:
            motivos.append(f"fila de severidad alta {f['id']} en estado {f['estado']}")
    fuentes = evaluacion2.get("fuentes") or {}
    for fu in cfg["filtro"]["fuentes_requeridas"]:
        est = (fuentes.get(fu) or {}).get("estado")
        if est != CONECTADA:
            motivos.append(f"fuente {fu} no conectada ({est})")
    for grupo in cfg["filtro"].get("al_menos_una_de") or []:  # 0.5.0: cobros por Payku o por el banco
        if not any((fuentes.get(fu) or {}).get("estado") == CONECTADA for fu in grupo):
            motivos.append(f"ninguna fuente de cobros conectada ({' o '.join(grupo)})")
    return {"pasa": not motivos, "motivos": motivos or ["verificada y completa"]}


def que_pulir(areas: List[Dict[str, Any]], cfg: Dict[str, Any], n: int = 5) -> List[Dict[str, Any]]:
    """Variables accionables cuyo tramo vecino más sube el puntaje (aprox. en puntos del global)."""
    con_dato = [a for a in areas if a.get("puntaje_ajustado") is not None and a["confianza"] > 0]
    den = sum(a["peso_global"] * a["confianza"] for a in con_dato)
    out = []
    for a in con_dato:
        maximo = sum(x["puntos_max"] for x in a["aportes"])
        for x in a["aportes"]:
            m = x["mejora_posible"]
            if not m or x["codigo"] in cfg.get("no_accionables", []) or not maximo:
                continue
            sube_area = 100 * (m["puntos"] - x["puntos"]) / maximo
            out.append({"area": a["area"], "codigo": x["codigo"], "valor": x["valor"], "hacia": m["hacia"],
                        "limite": m["limite"], "sube_puntos_area": round(sube_area, 1),
                        "sube_global_aprox": round(sube_area * a["peso_global"] * a["confianza"] / den, 2)})
    return sorted(out, key=lambda q: -q["sube_global_aprox"])[:n]


def _pct(x: float) -> str:
    return f"{100 * x:.2f} %".replace(".", ",")


def informe_cmf(cal: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Sensibilidad de la PI estándar de la CMF como texto accionable para la pyme (no son preguntas)."""
    c = cal.get("cmf")
    if not c:
        return []
    base = _pct(c["pi_estandar"])
    out = []
    for s in c["sensibilidad"]:
        if s["escenario"].startswith("mora de 1 a 29"):
            texto = f"con 1 día de mora tu PD estándar sube de {base} a {_pct(s['pi'])}: pagar al día es lo que más pesa"
        elif s["escenario"].startswith("mora"):
            texto = f"con {s['escenario']} tu PD estándar sube a {_pct(s['pi'])}"
        else:
            texto = f"con garantía real que cubra el crédito (PTVG <= 100 %) tu PD estándar baja a {_pct(s['pi'])}"
        out.append({"id": "CMF-" + s["escenario"].replace(" ", "-"), "area": "uso_de_fondos_y_capacidad_de_pago",
                    "fuente": "CMF cap. B-1", "tipo": "sensibilidad_cmf", "texto": texto, "pi": s["pi"],
                    "accionable": True})
    if c.get("categoria_equivalente"):
        out.append({"id": "CMF-categoria", "area": None, "fuente": "CMF cap. B-1", "tipo": "sensibilidad_cmf",
                    "texto": f"tu PD del modelo ({_pct(cal['pd'])}) equivale a la categoría {c['categoria_equivalente']} "
                             "de la cartera individual de la CMF", "pi": None, "accionable": False})
    return out


def _m(x: float) -> str:
    return f"{x / 1e6:,.2f} M".replace(",", "_").replace(".", ",").replace("_", ".")


def capacidad_pago(ev: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Resumen para la ficha del banco: DSCR puntual, probabilidad de no cubrir la cuota (Monte Carlo por bloques),
    la misma bajo estrés y el punto de equilibrio. None si no hay DSCR."""
    vs = {v["codigo"]: v for v in ev.get("variables") or []}
    cob = vs.get("cobertura_cuota") or {}
    if cob.get("valor") is None:
        return None
    d = cob.get("distribucion") or {}
    de = d.get("estres") or {}
    eq = (vs.get("ventas_equilibrio_cuota") or {}).get("detalle")
    return {"dscr": round(cob["valor"], 3),
            "prob_no_cubre_cuota": (d.get("prob") or {}).get("bajo_1"),
            "prob_bajo_1_25": (d.get("prob") or {}).get("bajo_1_25"),
            "dscr_p10": d.get("p10"), "dscr_p50": d.get("p50"), "dscr_p90": d.get("p90"),
            "prob_no_cubre_cuota_estresada": (de.get("prob") or {}).get("bajo_1"),
            "metodo": d.get("metodo"), "n_simulaciones": d.get("n_simulaciones"), "semilla": d.get("semilla"),
            "motivo_sin_distribucion": cob.get("motivo_sin_distribucion"),
            "equilibrio": eq}


def informe_capacidad(ev: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Probabilidad de no cubrir la cuota y punto de equilibrio como texto accionable para la pyme."""
    cp = capacidad_pago(ev)
    if not cp:
        return []
    out = []
    area = "uso_de_fondos_y_capacidad_de_pago"
    p1 = cp["prob_no_cubre_cuota"]
    if p1 is not None:
        texto = (f"en {round(100 * p1)} de cada 100 escenarios armados con tus propios meses, el flujo no alcanza "
                 f"para la cuota (DSCR < 1)")
        if cp["prob_bajo_1_25"] is not None:
            texto += f"; en {round(100 * cp['prob_bajo_1_25'])} de cada 100 no llega a la holgura de 1,25"
        if cp["prob_no_cubre_cuota_estresada"] is not None:
            texto += (f"; si tus ventas cayeran 20 %, no la cubriría en "
                      f"{round(100 * cp['prob_no_cubre_cuota_estresada'])} de cada 100")
        out.append({"id": "MC-cuota", "area": area, "fuente": "ERP+DEC", "tipo": "probabilidad_cuota",
                    "texto": texto, "prob": p1, "accionable": True})
    eq = cp["equilibrio"]
    if eq:
        v1, v125 = eq["ventas_necesarias"]["dscr_1"], eq["ventas_necesarias"]["dscr_1_25"]
        hoy, b = eq["ventas_mediana"], eq["brecha_vs_mediana"]["dscr_1_25"]
        texto = (f"necesitas vender {_m(v1)} al mes (neto de IVA) para cubrir la cuota y {_m(v125)} para hacerlo con "
                 f"holgura (DSCR 1,25); hoy vendes {_m(hoy)} (mediana de 12 meses)")
        texto += (f": te falta {round(100 * b)} % o puedes pedir un monto menor o a más plazo" if b > 0
                  else f": tienes {round(-100 * b)} % de holgura")
        out.append({"id": "EQ-cuota", "area": area, "fuente": "ERP+DEC", "tipo": "equilibrio_cuota",
                    "texto": texto, "ventas_necesarias": eq["ventas_necesarias"], "accionable": True})
    return out


def _ficha_banco(ev, filas, areas, cal, informe) -> Dict[str, Any]:
    return {
        "expediente_id": ev.get("expediente_id"), "corte": ev.get("corte"), "version_modelo": ev.get("version_modelo"),
        "calificacion": cal,
        "areas": [{"area": a["area"], "peso_global": a["peso_global"], "puntaje_ajustado": a["puntaje_ajustado"],
                   "confianza": a["confianza"]} for a in areas],
        "dudas": [{"id": f["id"], "disparador": f["disparador"], "area": f["area"], "severidad": f["severidad"],
                   "estado": f["estado"], "evidencia": f["evidencia"], "resumen": f.get("resumen")} for f in filas],
        "informe": informe,
        "cmf": cal.get("cmf"), "perdida_esperada": cal.get("perdida_esperada"),
        "cinco_c": ev.get("cinco_c"), "indicadores_estandar": ev.get("indicadores_estandar"),
        "estres": ev.get("estres"), "capacidad_pago": capacidad_pago(ev),
        "fuentes": {k: v["estado"] for k, v in ev["fuentes"].items()},
        "nota": "solo llega al banco si la pyme acepta compartirla (D-014); prestar es decisión de una persona del banco",
    }


def aplicar_respuestas(evaluacion: Dict[str, Any], respuestas: List[Dict[str, Any]], *,
                       expediente: Optional[Dict[str, Any]] = None,
                       scorecards: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """`respuestas`: `[{id, estado: explicada|contradicha|sin_respuesta|dato_aportado, resumen, datos?}]`."""
    cfg = dict(SCORECARDS, **(scorecards or {}))
    por_id, duplicadas = _validar(respuestas)
    ids = {f["id"] for f in evaluacion["faltantes"]}
    avisos = [f"respuesta repetida para {i}: vale la primera" for i in duplicadas]
    datos: Dict[str, Any] = {}
    for i, r in list(por_id.items()):
        if r["estado"] != "dato_aportado":
            continue
        if i not in ids:  # 0.5.3: un id que no es fila de la base no aporta datos
            if r.get("datos"):
                avisos.append(f"{i} no es una fila de la base: sus datos se ignoran")
            continue
        limpios, av = _limpiar_datos(r.get("datos"), cfg) if r.get("datos") is not None else ({}, [])
        avisos += [f"{i}: {a}" for a in av]
        if not limpios:
            # 0.5.3: dato_aportado sin un dato válido no cierra la fila: cuenta como explicada
            por_id[i] = dict(r, estado="explicada",
                             resumen=(r.get("resumen") or "") + " [dato_aportado sin datos válidos: cuenta como explicada]")
            avisos.append(f"{i}: dato_aportado sin datos válidos, cuenta como explicada")
            continue
        datos.update(limpios)
    ev = evaluacion
    if datos and expediente is not None:
        ev = _reevaluar(expediente, datos, scorecards)
    elif datos:
        avisos.append("llegaron datos aportados sin el expediente: la fila se cierra pero no se recalculan variables")
    recalculada = ev is not evaluacion
    filas = _marcar(evaluacion, ev, por_id, recalculada)
    informe = ev.get("informe") or []
    base = {"version_modelo": ev.get("version_modelo"), "expediente_id": ev.get("expediente_id"),
            "recalculada": recalculada, "avisos": avisos, "compuertas": ev["compuertas"], "fuentes": ev["fuentes"],
            "respuestas_ignoradas": sorted(i for i in por_id if i not in ids),
            "indicadores_estandar": ev.get("indicadores_estandar"), "cinco_c": ev.get("cinco_c"),
            "estres": ev.get("estres")}

    justificacion = revisar(filas, ev["compuertas"])
    if justificacion:
        conds = sorted({j["condicion"] for j in justificacion})
        cal = dict(ev["calificacion"], motivos=list(ev["calificacion"]["motivos"]) +
                   ["perfil rechazado: no cumple " + "; ".join(conds)])
        res = dict(base, estado="rechazado", justificacion=justificacion, faltantes=ordenar(filas, ev["areas"]),
                   areas=ev["areas"], calificacion=cal)
        res["filtro"] = filtro(res, cfg)
        res["salidas"] = {"pyme": {"informe": informe + informe_cmf(cal) + informe_capacidad(ev),
                                   "que_pulir": que_pulir(ev["areas"], cfg),
                                   "justificacion": justificacion}, "banco": None}
        return res

    _castigos(filas, ev["areas"], cfg)
    areas = calificacion.ajustar_areas(ev["areas"], filas)
    filas = ordenar(filas, areas)
    abiertas = [f for f in filas if f["estado"] in ABIERTOS]
    por_codigo = {v["codigo"]: v for v in ev.get("variables") or []}
    tps = calificacion.topes(por_codigo, [d["id"] for d in ev.get("disparadores") or [] if d.get("activo")], cfg)
    cal = calificacion.primera(areas, abiertas, all(g["pasa"] for g in ev["compuertas"].values()), cfg, tps)
    cal = calificacion.con_referencias(cal, por_codigo, cfg)
    res = dict(base, estado="segunda_calificacion", justificacion=[], faltantes=filas, areas=areas, calificacion=cal)
    res["filtro"] = filtro(res, cfg)
    res["salidas"] = {
        "pyme": {"informe": informe + informe_cmf(cal) + informe_capacidad(ev), "que_pulir": que_pulir(areas, cfg),
                 "justificacion": []},
        "banco": _ficha_banco(ev, filas, areas, cal, informe) if res["filtro"]["pasa"] else None,
    }
    return res
