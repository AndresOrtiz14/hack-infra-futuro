"""Pasos 1 a 7 del modelo: expediente -> normalizado -> compuertas -> variables -> puntaje por área ->
disparadores T1–T13 y castigo de las dudas -> primera calificación (con referencias CMF y pérdida esperada) ->
base de faltantes ordenada. Suma indicadores estándar, 5 C y escenario de estrés (estandar.py) para leer.
La entrevista y la segunda calificación (pasos 8 y 9) están en entrevista.py.
Función pura: no lee el reloj, la red ni el entorno; la configuración se carga una vez al importar."""
from __future__ import annotations

from datetime import date
from typing import Any, Dict, Optional

from . import calificacion, compuertas, disparadores, estandar, estocastico, normalizar, scorecard, variables
from .comun import ESTADOS, FUENTES, FUENTES_OPCIONALES, ExpedienteInvalido, SinConsentimiento
from .faltantes import DATO_FALTANTE, MEDIA, castigo_base, fila, ordenar

VERSION_MODELO = "0.5.3"
SCORECARDS = scorecard.cargar_config()


def _fecha(valor: Any, campo: str) -> date:
    try:
        return date.fromisoformat(str(valor)[:10])
    except (TypeError, ValueError):
        raise ExpedienteInvalido(f"{campo} inválido: {valor!r}")


def validar(expediente: Dict[str, Any]) -> None:
    for llave in ("pyme", "corte", "periodo", "fuentes", "consentimiento"):
        if llave not in expediente:
            raise ExpedienteInvalido(f"falta '{llave}'")
    if not (expediente["consentimiento"] or {}).get("aceptado_en"):
        raise SinConsentimiento("el expediente no trae consentimiento")
    _fecha(expediente["corte"], "corte")
    _fecha(expediente["periodo"].get("hasta"), "periodo.hasta")
    for nombre in FUENTES:
        f = expediente["fuentes"].get(nombre)
        if f is None and nombre in FUENTES_OPCIONALES:
            continue
        if f is None or f.get("estado") not in ESTADOS:
            raise ExpedienteInvalido(f"fuente {nombre} sin estado válido")


def estres(vs_por_codigo: Dict[str, Dict[str, Any]], cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Escenario estresado de la EBA: `{supuestos, dscr_base, dscr_estresado, pasa, prob_bajo_1, prob_bajo_minimo,
    metodo_prob}`; pasa = DSCR estresado puntual >= dscr_minimo (None sin dato). Las probabilidades salen del Monte
    Carlo por bloques de `cobertura_cuota.distribucion.estres` (None si no hay distribución) y no cambian `pasa`."""
    e = cfg.get("estres") or {}
    cob = vs_por_codigo.get("cobertura_cuota") or {}
    base = cob.get("valor")
    est = (vs_por_codigo.get("cobertura_cuota_estresada") or {}).get("valor")
    de = (cob.get("distribucion") or {}).get("estres") or {}
    prob = de.get("prob") or {}
    return {"supuestos": {k: e.get(k) for k in ("caida_ventas", "alza_tasa_anual", "dscr_minimo", "fuente")},
            "dscr_base": None if base is None else round(base, 3),
            "dscr_estresado": None if est is None else round(est, 3),
            "pasa": None if est is None else est >= e.get("dscr_minimo", 1.2),
            "prob_bajo_1": prob.get("bajo_1"),
            "prob_bajo_minimo": prob.get(estocastico.clave(e.get("dscr_minimo", 1.2))),
            "metodo_prob": "montecarlo_bloques" if prob else None}


def extras(vs_por_codigo: Dict[str, Dict[str, Any]], cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Salidas de lectura para el informe y el banco (no cambian el puntaje)."""
    inds = estandar.indicadores(vs_por_codigo, cfg)
    return {"indicadores_estandar": inds, "cinco_c": estandar.cinco_c(inds, cfg), "estres": estres(vs_por_codigo, cfg)}


def ajustar_historia(areas, meses: int, cfg: Dict[str, Any]):
    """Con menos de `meses_plenos` meses de historia, la confianza de las áreas de flujo baja en proporción."""
    h = cfg.get("historia") or {}
    factor = min(1.0, meses / h["meses_plenos"]) if h.get("meses_plenos") else 1.0
    out = []
    for a in areas:
        if a["area"] in (h.get("areas") or []) and factor < 1:
            a = dict(a, confianza=round(a["confianza"] * factor, 3), factor_historia=round(factor, 3))
        out.append(a)
    return out


def evaluar_pyme(expediente: Dict[str, Any], scorecards: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """`scorecards`: tramos, pesos, umbrales y castigos; por defecto, scorecards.json (cargado al importar).
    Las secciones que no trae se toman de scorecards.json."""
    validar(expediente)
    cfg = dict(SCORECARDS, **(scorecards or {}))
    n = normalizar.normalizar(expediente)
    gates = compuertas.evaluar(n)
    faltantes = list(gates["faltantes"])
    base = {
        "version_modelo": VERSION_MODELO,
        "version_scorecards": cfg.get("version"),
        "expediente_id": expediente.get("id"),
        "corte": n["corte"],
        "fuentes": {k: {"estado": v, "motivo": n["motivos"].get(k)} for k, v in n["estados"].items()},
        "compuertas": gates["detalle"],
    }
    informe = disparadores.informe(n)
    if not gates["pasa"]:
        cal = calificacion.con_referencias(calificacion.primera([], faltantes, False, cfg), {}, cfg)
        return dict(base, estado="sin_calificacion", variables=[], areas=[], disparadores=[],
                    calificacion=cal, informe=informe, faltantes=ordenar(faltantes, []),
                    requiere_entrevista=bool(faltantes), **extras({}, cfg))
    vs = variables.calcular(n, cfg.get("estres"), cfg.get("estocastico"), variables.umbrales_coherencia(cfg))
    por_codigo = {v["codigo"]: v for v in vs}
    areas = ajustar_historia(scorecard.puntuar(vs, cfg), len(n["meses"]), cfg)
    for a in areas:
        # 0.5.1: si todo lo que le falta al área no existe para este negocio (las fuentes están, pero vende solo con
        # boleta o no compra con factura: `castiga` falso), no hay nada que pedirle a la pyme y no se abre fila. El
        # área igual queda "sin dato" y no cuenta para el global.
        if a["sin_dato"] and any(x.get("castiga") for x in a["variables_sin_dato"]):
            faltantes.append(fila(f"area-{a['area']}", area=a["area"], tipo=DATO_FALTANTE, disparador="cobertura",
                                  variable=None, severidad=MEDIA, fuente="varias", valor=a["cobertura"],
                                  pregunta_objetivo="faltan datos para puntuar esta área: " +
                                  ", ".join(f"{x['codigo']} ({x['motivo']})" for x in a["variables_sin_dato"])))
    lista, filas_t = disparadores.evaluar_con_filas(n, por_codigo, n["estados"], cfg)
    con_puntaje = {a["area"] for a in areas if a["puntaje"] is not None}
    for f in filas_t:
        c = castigo_base(f, cfg)
        f["impacto_puntos"] = -c if c is not None and f["area"] in con_puntaje else None
    faltantes.extend(filas_t)
    areas = calificacion.ajustar_areas(areas, faltantes)
    faltantes = ordenar(faltantes, areas)
    tps = calificacion.topes(por_codigo, [d["id"] for d in lista if d.get("activo")], cfg)
    cal = calificacion.con_referencias(calificacion.primera(areas, faltantes, True, cfg, tps), por_codigo, cfg)
    return dict(base, estado="calificable", variables=vs, areas=areas, disparadores=lista, calificacion=cal,
                informe=informe, faltantes=faltantes, requiere_entrevista=bool(faltantes), **extras(por_codigo, cfg))
