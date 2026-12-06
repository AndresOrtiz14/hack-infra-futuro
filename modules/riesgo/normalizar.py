"""Capa 1: del crudo de cada fuente a números comparables. Funciones puras: no leen el reloj ni la red.

- Montos de texto ("71225368") a CLP enteros.
- Porcentajes de Fapro en texto ("12.000" = 12 %) a fracciones (0,12).
- Series mensuales alineadas a los 12 meses cerrados del expediente ("AAAA-MM").
- Datos de terceros solo agregados: participaciones, nunca RUT ni nombres.
"""
from __future__ import annotations

import math
import re
import statistics
from datetime import date, datetime
from typing import Any, Dict, Iterable, List, Optional, Tuple

from .comun import CONECTADA, FALLIDA, VACIA, clave_documento, normalizar_nombre, personas_fapro

Serie = Dict[str, int]


# ---------- conversiones ----------

def a_clp(valor: Any) -> Optional[int]:
    """'71225368', 71225368, '71225368.0', '$71.225.368' -> 71225368. None si no hay número."""
    if valor is None or valor == "":
        return None
    if isinstance(valor, bool):
        return None  # 0.5.3: True/False no son montos
    if isinstance(valor, (int, float)):
        return int(round(valor)) if math.isfinite(valor) else None  # 0.5.3: inf y NaN no son montos
    texto = str(valor).strip().replace("$", "").replace(" ", "")
    if texto.count(".") > 1 or ("." in texto and len(texto.split(".")[-1]) == 3 and "," not in texto
                                and texto.replace(".", "").isdigit() and len(texto) > 4):
        texto = texto.replace(".", "")  # separador de miles chileno
    texto = texto.replace(",", ".")
    try:
        x = float(texto)
    except ValueError:
        return None
    return int(round(x)) if math.isfinite(x) else None  # 0.5.3: "inf" lanzaba OverflowError


def a_meses(valor: Any) -> Optional[int]:
    """0.5.3: plazo en meses: 24, "24", "24 meses", 24.0 -> 24. None si no es un plazo entre 1 y 360 meses."""
    if valor is None or isinstance(valor, bool):
        return None
    if isinstance(valor, (int, float)):
        x = valor if math.isfinite(valor) else None
    else:
        m = re.match(r"\s*(\d+(?:[.,]\d+)?)", str(valor))
        x = float(m.group(1).replace(",", ".")) if m else None
    if x is None or x != int(x) or not 1 <= x <= 360:
        return None
    return int(x)


def si_no(valor: Any) -> bool:
    """0.5.3: True, 1, "true", "1", "si", "sí", "yes" -> True; lo demás (incluido "false") -> False."""
    if isinstance(valor, bool):
        return valor
    if isinstance(valor, (int, float)):
        return valor == 1
    return str(valor or "").strip().lower() in ("true", "1", "si", "sí", "yes", "verdadero")


def pct_texto_a_fraccion(valor: Any) -> Optional[float]:
    """Fapro entrega porcentajes como '12.000' (doce por ciento)."""
    if valor is None or valor == "":
        return None
    try:
        return float(str(valor).replace(",", ".")) / 100
    except ValueError:
        return None


def mes_de(fecha: Any) -> Optional[str]:
    """'2026-03-17', '2026-03-17 14:10:03', '202603', 202603, '17/03/2026' -> '2026-03'."""
    if fecha is None:
        return None
    t = str(fecha).strip()
    if len(t) == 6 and t.isdigit():
        return f"{t[:4]}-{t[4:]}"
    if len(t) >= 7 and t[4] == "-":
        return t[:7]
    if len(t) == 10 and t[2] == "/":
        return f"{t[6:]}-{t[3:5]}"
    return None


def a_fecha(valor: Any) -> Optional[date]:
    if not valor:
        return None
    try:
        return datetime.strptime(str(valor)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def meses_del_periodo(hasta: str, n: int = 12) -> List[str]:
    a, m = int(hasta[:4]), int(hasta[5:7])
    out = []
    for _ in range(n):
        out.append(f"{a}-{m:02d}")
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    return list(reversed(out))


def alinear(serie: Dict[str, int], meses: List[str]) -> Serie:
    return {m: int(serie.get(m, 0)) for m in meses}


def _data(resp: Any, *llaves: str) -> Any:
    x = resp
    for k in ("data",) + llaves:
        if not isinstance(x, dict):
            return None
        x = x.get(k)
    return x


def participaciones(montos: Iterable[Optional[int]]) -> List[float]:
    """Montos por tercero -> participaciones ordenadas de mayor a menor (sin identidades)."""
    pos = [m for m in montos if m and m > 0]
    total = sum(pos)
    return sorted((m / total for m in pos), reverse=True) if total else []


# ---------- por fuente ----------

def payku(f: Dict[str, Any], meses: List[str]) -> Dict[str, Any]:
    crudo = f.get("crudo") or {}
    cobrado: Dict[str, int] = {}
    por_dia: Dict[str, int] = {}
    n_total = n_malas = 0
    for t in crudo.get("transacciones") or []:
        mes = mes_de(t.get("created_at"))
        if mes not in meses:
            continue
        n_total += 1
        nf = t.get("nullify")
        anulada = isinstance(nf, dict) and nf.get("status") == "complete"  # 0.5.3: nullify como texto botaba todo
        if t.get("status") != "success" or anulada:
            n_malas += 1
            continue
        cobrado[mes] = cobrado.get(mes, 0) + (a_clp(t.get("amount")) or 0)
        dia = str(t.get("created_at") or "")[:10]
        if len(dia) == 10:
            por_dia[dia] = por_dia.get(dia, 0) + (a_clp(t.get("amount")) or 0)
    bruto = comision = 0
    depositado: Dict[str, int] = {}
    for c in crudo.get("conciliaciones") or []:
        for t in c.get("transaction") or []:
            bruto += a_clp(t.get("amount")) or 0
            comision += a_clp(t.get("fee")) or 0
            mes_dep = mes_de(t.get("deposit_date"))
            if mes_dep in meses:
                depositado[mes_dep] = depositado.get(mes_dep, 0) + (a_clp(t.get("amount_deposit")) or 0)
    return {
        "cobrado_mes": alinear(cobrado, meses) if n_total else None,
        "meses_con_cobros": sum(1 for m in meses if cobrado.get(m)),
        # cobrado por día con cobros (para el bootstrap de T1): {mes: [monto de cada día]}
        "cobrado_dias_mes": {m: [v for d, v in sorted(por_dia.items()) if d[:7] == m] for m in meses} if n_total else None,
        "n_transacciones": n_total,
        "n_rechazadas_o_anuladas": n_malas,
        "comision_sobre_bruto": (comision / bruto) if bruto else None,
        # lo que Payku dice que depositó, por mes del depósito (para cruzarlo con el banco)
        "depositado_mes": alinear(depositado, meses) if depositado else None,
    }


_EFECTIVO = re.compile(r"dep(osito|\.)?\s*(en\s*)?efectivo", re.IGNORECASE)
_PRESTAMO = re.compile(r"pr[eé]stamo|desembolso|cr[eé]dito\s+(comercial|de\s+consumo|fogape|corfo)|l[ií]nea\s+de\s+cr[eé]dito",
                       re.IGNORECASE)


def _rut(x: Any) -> str:
    return re.sub(r"[^0-9K]", "", str(x or "").upper())


def banco(f: Dict[str, Any], meses: List[str], rut_pyme: Optional[str] = None) -> Dict[str, Any]:
    """Fintoc (0.5.0): entradas, salidas y flujo por mes de la cuenta conectada, más los abonos de Payku y los
    depósitos en efectivo. Los movimientos pendientes no cuentan. Montos con signo: + entra, − sale.
    No son ventas ni gastos: los traspasos entre cuentas de la misma pyme (el RUT de la contraparte es el suyo) no
    cuentan en ningún lado, y los desembolsos de préstamos van aparte (`prestamos_mes`), fuera de las entradas."""
    crudo = f.get("crudo") or {}
    propio = _rut(rut_pyme)
    entradas: Dict[str, int] = {}
    salidas: Dict[str, int] = {}
    payku_ab: Dict[str, int] = {}
    efectivo: Dict[str, int] = {}
    prestamos: Dict[str, int] = {}
    financieros: Dict[str, int] = {}
    n = 0
    for mv in crudo.get("movimientos") or []:
        if mv.get("pending"):
            continue
        mes = mes_de(mv.get("post_date") or mv.get("transaction_date"))
        if mes not in meses:
            continue
        monto = a_clp(mv.get("amount")) or 0
        n += 1
        otra = (mv.get("sender_account") if monto >= 0 else mv.get("recipient_account")) or {}
        if propio and _rut(otra.get("holder_id")) == propio:
            continue  # traspaso entre cuentas propias
        if monto >= 0 and _PRESTAMO.search(f"{mv.get('description') or ''} {mv.get('comment') or ''}"):
            prestamos[mes] = prestamos.get(mes, 0) + monto
            continue
        if monto >= 0:
            entradas[mes] = entradas.get(mes, 0) + monto
            texto = f"{mv.get('description') or ''} {(mv.get('sender_account') or {}).get('holder_name') or ''}"
            if "PAYKU" in texto.upper():
                payku_ab[mes] = payku_ab.get(mes, 0) + monto
            if _EFECTIVO.search(texto):
                efectivo[mes] = efectivo.get(mes, 0) + monto
        else:
            salidas[mes] = salidas.get(mes, 0) - monto
            # 0.5.3: cuotas, leasing e intereses que se pagan desde la cuenta (deuda que el ERP puede no mostrar)
            if clase_egreso(f"{mv.get('description') or ''} {mv.get('comment') or ''}") == "financiero":
                financieros[mes] = financieros.get(mes, 0) - monto
    saldos = [a_clp(((c.get("balance") or {}).get("current"))) for c in crudo.get("cuentas") or []]
    saldos = [s for s in saldos if s is not None]
    if not n:
        return {"entradas_mes": None, "salidas_mes": None, "flujo_mes": None, "payku_mes": None, "efectivo_mes": None,
                "prestamos_mes": None, "financieros_mes": None, "saldo": sum(saldos) if saldos else None, "meses_con_movimientos": 0}
    ent, sal = alinear(entradas, meses), alinear(salidas, meses)
    return {
        "entradas_mes": ent,
        "salidas_mes": sal,
        "flujo_mes": {m: ent[m] - sal[m] for m in meses},
        "payku_mes": alinear(payku_ab, meses),
        "efectivo_mes": alinear(efectivo, meses),
        "prestamos_mes": alinear(prestamos, meses),
        "financieros_mes": alinear(financieros, meses),
        "saldo": sum(saldos) if saldos else None,
        "meses_con_movimientos": sum(1 for m in meses if entradas.get(m) or salidas.get(m)),
    }


def fapro(f: Dict[str, Any], meses: List[str], partes: Dict[str, str]) -> Dict[str, Any]:
    c = f.get("crudo") or {}
    perfil = _data(c.get("perfil"), "company") or {}
    # Ventas declaradas: facturas del resumen mensual + boletas del mes (por verificar si el resumen ya incluye boletas)
    ventas: Dict[str, int] = {}
    compras: Dict[str, int] = {}
    for fila in _data(c.get("resumen_mensual"), "data") or []:
        mes = mes_de(fila.get("periodo"))
        destino = ventas if fila.get("operacion") == "VENTA" else compras if fila.get("operacion") == "COMPRA" else None
        if mes and destino is not None:
            destino[mes] = destino.get(mes, 0) + (a_clp(fila.get("total_neto")) or 0)
    boletas: Dict[str, int] = {}
    for llave, resp in c.items():
        if llave.startswith("boletas_"):
            for fila in (resp or {}).get("data") or []:
                if fila.get("operacion") == "VENTA":
                    mes = mes_de(fila.get("periodo"))
                    boletas[mes] = boletas.get(mes, 0) + (a_clp(fila.get("monto_neto")) or 0)
    for mes, monto in boletas.items():
        ventas[mes] = ventas.get(mes, 0) + monto

    def personas(llave: str, lista: str, sufijo: str) -> Optional[List[Dict[str, Any]]]:
        return personas_fapro(c.get(llave), lista, sufijo) if partes.get(llave) == CONECTADA else None

    auth = perfil.get("authentication")

    def hay(llave: str, vacia_es_cero: bool = False) -> bool:
        """¿Se puede usar la parte? Vacía cuenta como "cero" solo si la pyme está vinculada con Clave SII:
        con certificado digital, Fapro devuelve vacío sin error en socios, representantes y TGR."""
        estado = partes.get(llave)
        return estado == CONECTADA or (vacia_es_cero and estado == VACIA and auth == "password")

    deuda_tgr = 0
    for d in _data(c.get("tgr_deuda"), "tgr_certificate_debt_agreements") or []:
        if not si_no(d.get("has_tgr_agreement")):  # 0.5.3: "false" como texto borraba la deuda
            deuda_tgr += a_clp(d.get("total")) or 0
    convenios = _data(c.get("tgr_convenios"), "tgr_agreements") or []
    contribuyente = _data(c.get("carpeta_tributaria"), "Datos del Contribuyente") or {}
    compras_docs = {clave_documento(d.get("rut_emisor"), d.get("folio"), d.get("tipo_documento")):
                    a_clp(d.get("monto_total_factura")) or 0
                    for d in _data(c.get("docs_compra"), "facturas_compras") or []}
    inicio = a_fecha(perfil.get("start_activities_date"))
    return {
        "autenticacion": auth,
        "inicio_actividades": inicio.isoformat() if inicio else None,
        "es_mipyme": str(perfil.get("es_mipyme")) == "1" if perfil else None,
        "tramo": _data(c.get("categoria"), "tramo"),
        "tiene_datos_tramo": _data(c.get("categoria"), "tiene_datos"),
        "vigente": (_data(c.get("certificado"), "estado") == "VIGENTE") if partes.get("certificado") == CONECTADA else None,
        "socios": personas("socios", "Socios", "socio"),
        "socios_estado": partes.get("socios", FALLIDA),
        "representantes": personas("representantes", "representantes", "representante"),
        "representantes_estado": partes.get("representantes", FALLIDA),
        "ventas_mes": alinear(ventas, meses) if partes.get("resumen_mensual") == CONECTADA or boletas else None,
        "compras_mes": alinear(compras, meses) if partes.get("resumen_mensual") == CONECTADA else None,
        "meses_con_ventas": sum(1 for m in meses if ventas.get(m)),
        "observaciones": contribuyente.get("Observaciones tributarias"),
        "actividades": {k: v for k, v in (contribuyente.get("Actividades Económicas") or {}).items() if k.isdigit()},
        "clientes_part": participaciones(a_clp(x.get("Monto_total_vendido")) for x in _data(c.get("clientes"), "customer") or [])
        if partes.get("clientes") == CONECTADA else None,
        "proveedores_part": participaciones(a_clp(x.get("Monto total comprado")) for x in _data(c.get("proveedores"), "supplier") or [])
        if partes.get("proveedores") == CONECTADA else None,
        "monto_cedido": a_clp(_data(c.get("monto_cedido"), "monto_cedido")) if hay("monto_cedido") else None,
        "nc_sobre_ventas": _data(c.get("nc_ventas"), "porcentaje_nota_credito_sobre_ventas_totales"),
        "reclamadas_sobre_ventas": _data(c.get("reclamadas_ventas"), "%_factura_reclamada_sobre_venta"),
        "monto_pagar_30d": a_clp(_data(c.get("monto_pagar_30"), "monto_pagar")) if hay("monto_pagar_30") else None,
        "deuda_tgr_sin_convenio": deuda_tgr if hay("tgr_deuda", vacia_es_cero=True) else None,
        "convenio_tgr_atrasado": any((a_clp(a.get("overdue_count")) or 0) > 0 for a in convenios)
        if hay("tgr_convenios", vacia_es_cero=True) else None,
        "compras_docs": compras_docs if hay("docs_compra", vacia_es_cero=True) else None,
    }


def _mediana(xs: List[float]) -> Optional[float]:
    return statistics.median(xs) if xs else None


# Clases de egreso por la primera palabra que calce (prefijo, sin tildes). Lo que no calza es gasto operativo.
CLASES_EGRESO = ("compra", "impuesto", "financiero", "operativo")
PALABRAS_EGRESO = (
    ("financiero", ("CUOTA", "CREDITO", "LEASING", "PRESTAMO", "INTERES", "DIVIDENDO", "FACTORING", "COMISION BANC")),
    ("impuesto", ("IVA", "PPM", "IMPUESTO", "F29", "TGR", "RENTA", "CONTRIBUCION")),
    ("compra", ("COMPRA", "PROVEEDOR", "MERCADERIA", "INSUMO", "MATERIA PRIMA")),
)


def clase_egreso(concepto: Any) -> Optional[str]:
    """compra | impuesto | financiero | operativo; None si el movimiento no trae concepto."""
    t = normalizar_nombre(str(concepto or ""))
    if not t:
        return None
    palabras = t.split()
    if palabras[0].startswith(("COMPRA", "PROVEEDOR")):
        return "compra"  # 0.5.3: "compra a credito" es una compra, no un pago financiero (inflaba el DSCR)
    for clase, claves in PALABRAS_EGRESO:
        for k in claves:
            if (" " in k and k in t) or any(p.startswith(k) for p in palabras):
                return clase
    return "operativo"


def erp(f: Dict[str, Any], meses: List[str], corte: date) -> Dict[str, Any]:
    c = f.get("crudo") or {}
    docs = c.get("documentos") or []
    pagos_por_doc: Dict[str, List[Tuple[date, int]]] = {}
    for p in c.get("pagos") or []:
        d = a_fecha(p.get("fecha"))
        if d:
            pagos_por_doc.setdefault(str(p.get("documento")), []).append((d, a_clp(p.get("monto")) or 0))

    ventas: Dict[str, int] = {}
    costo: Dict[str, int] = {}
    compras: Dict[str, int] = {}
    ventas_sin_costo = ventas_n = 0
    dias_cobro: List[float] = []
    cxc_vencida = 0
    atrasos: List[float] = []
    compras_n = compras_atrasadas = 0
    cxp_pendiente = 0
    compras_docs: Dict[Tuple[str, str, str], int] = {}
    contrapartes = {str(x.get("id")): x for x in c.get("contrapartes") or []}
    for d in docs:
        mes, fecha = mes_de(d.get("fecha")), a_fecha(d.get("fecha"))
        tipo = str(d.get("tipo") or "").strip().lower()  # 0.5.3: "Venta" no se reconocía
        neto, total = a_clp(d.get("neto")) or 0, a_clp(d.get("total")) or 0
        pagos = pagos_por_doc.get(str(d.get("id")), [])
        pagado = sum(m for _, m in pagos)
        venc = a_fecha(d.get("vencimiento"))
        if tipo in ("venta", "nota_debito"):
            if mes in meses:
                ventas[mes] = ventas.get(mes, 0) + neto
                ventas_n += 1
                if d.get("costo") is None:
                    ventas_sin_costo += 1
                else:
                    costo[mes] = costo.get(mes, 0) + (a_clp(d.get("costo")) or 0)
            if venc and fecha and venc > fecha and pagos:
                dias_cobro.append((max(p for p, _ in pagos) - fecha).days)
            if venc and venc < corte and total - pagado > 0:
                cxc_vencida += total - pagado
        elif tipo == "nota_credito" and mes in meses:
            ventas[mes] = ventas.get(mes, 0) - neto
        elif tipo == "compra":
            if mes in meses:
                compras[mes] = compras.get(mes, 0) + neto
                compras_n += 1
                limite = venc or fecha
                ultimo = max((p for p, _ in pagos), default=None)
                if total - pagado > 0:
                    cxp_pendiente += total - pagado
                    if limite and (corte - limite).days > 30:
                        compras_atrasadas += 1
                        atrasos.append((corte - limite).days)
                elif ultimo and limite and (ultimo - limite).days > 30:
                    compras_atrasadas += 1
                    atrasos.append((ultimo - limite).days)
                elif ultimo and limite:
                    atrasos.append(max(0, (ultimo - limite).days))
            cp = contrapartes.get(str(d.get("contraparte"))) or {}
            # el modelo común no trae el tipo de DTE: se asume factura electrónica (33) si no viene `tipo_fiscal`
            compras_docs[clave_documento(cp.get("id_fiscal"), d.get("numero_fiscal"), d.get("tipo_fiscal") or "33")] = total

    egresos: Dict[str, int] = {}
    flujo: Dict[str, int] = {}
    por_clase: Dict[str, Dict[str, int]] = {k: {} for k in CLASES_EGRESO}
    egresos_sin_concepto = 0
    for mv in c.get("movimientos") or []:
        mes = mes_de(mv.get("fecha"))
        if mes not in meses:
            continue
        monto = a_clp(mv.get("monto")) or 0
        flujo[mes] = flujo.get(mes, 0) + monto
        if monto < 0:
            egresos[mes] = egresos.get(mes, 0) - monto
            clase = clase_egreso(mv.get("concepto"))
            if clase is None:
                egresos_sin_concepto += 1
            else:
                por_clase[clase][mes] = por_clase[clase].get(mes, 0) - monto
    cuentas = c.get("cuentas") or []
    conciliadas = [x for x in cuentas if x.get("conciliado") is True]
    hay = bool(docs)
    return {
        "ventas_mes": alinear(ventas, meses) if hay else None,
        "costo_mes": alinear(costo, meses) if costo else None,
        "compras_mes": alinear(compras, meses) if hay else None,
        "egresos_mes": alinear(egresos, meses) if egresos else None,
        # egresos por clase según el concepto del movimiento (por palabras; por verificar con una categoría de
        # gasto del ERP). Si algún egreso no trae concepto, no se clasifica nada: los gastos quedan sin dato.
        "gastos_operativos_mes": alinear(por_clase["operativo"], meses) if egresos and not egresos_sin_concepto else None,
        "financieros_mes": alinear(por_clase["financiero"], meses) if egresos and not egresos_sin_concepto else None,
        "flujo_mes": alinear(flujo, meses) if flujo else None,
        "meses_con_movimientos": len(flujo),
        "caja": sum(a_clp(x.get("saldo")) or 0 for x in cuentas) if cuentas else None,
        "saldos_conciliados": (len(conciliadas) / len(cuentas)) if cuentas else None,
        "pct_ventas_sin_costo": (ventas_sin_costo / ventas_n) if ventas_n else None,
        "dso": _mediana(dias_cobro),
        "cxc_vencida": cxc_vencida if hay else None,
        "cxp_pendiente": cxp_pendiente if hay else None,
        "pct_compras_atraso_30d": (compras_atrasadas / compras_n) if compras_n else None,
        "dias_atraso_prov": _mediana(atrasos),
        "meses_con_documentos": sum(1 for m in meses if ventas.get(m)),
        "compras_docs": compras_docs if hay else None,
    }


def croma(f: Dict[str, Any]) -> Dict[str, Any]:
    """Cada resultado que nombra a la persona buscada es una coincidencia. Sin RUT en Croma:
    `exacta` solo si el nombre de la parte sancionada es idéntico; si no, es posible (homónimo)."""
    coincidencias = []
    no_consultadas: Dict[str, int] = {}
    for b in (f.get("crudo") or {}).get("busquedas") or []:
        nombre = b.get("nombre") or ""
        if b.get("estado") not in ("consultada", "cache"):
            # sin buscar no es "sin sanciones": se cuenta aparte y la variable queda sin dato
            no_consultadas[b["tipo"]] = no_consultadas.get(b["tipo"], 0) + 1
            continue
        for r in b.get("resultados") or []:
            if b["tipo"] == "sancion_cmf":
                if r.get("kind") not in (None, "sanction"):
                    continue
                parte = normalizar_nombre(r.get("party") or "")
                texto = normalizar_nombre(r.get("subject") or "")
                if nombre and (parte == nombre or nombre in texto):
                    coincidencias.append({"rol": b["rol"], "tipo": "sancion", "exacta": parte == nombre,
                                          "fecha": r.get("issued_at"), "referencia": r.get("id")})
            else:
                titulo = normalizar_nombre(r.get("case_title") or "")
                if nombre and nombre in titulo:
                    coincidencias.append({"rol": b["rol"], "tipo": b["tipo"], "exacta": False,
                                          "fecha": r.get("ruling_date"), "referencia": r.get("id"),
                                          "resultado": r.get("outcome") or r.get("decision")})
    return {"coincidencias": coincidencias, "no_consultadas": no_consultadas,
            "busquedas": len((f.get("crudo") or {}).get("busquedas") or [])}


# ---------- expediente completo ----------

def recortar_historia(meses: List[str], *fuentes: Optional[Dict[str, Any]]) -> List[str]:
    """Los meses desde el primero con ventas, cobros o movimientos en alguna fuente. Antes de ese mes la pyme no
    tiene historia: esos meses no son ventas en 0 (0.5.0). Recorta en el lugar las series de las fuentes."""
    def hay(m):
        for f in fuentes:
            for k in ("cobrado_mes", "ventas_mes", "flujo_mes"):
                if f and (f.get(k) or {}).get(m):
                    return True
        return False
    inicio = next((i for i, m in enumerate(meses) if hay(m)), 0)
    activos = meses[inicio:]
    if inicio:
        for f in fuentes:
            for k, v in list((f or {}).items()):
                if isinstance(v, dict) and set(v) == set(meses):
                    f[k] = {m: v[m] for m in activos}
    return activos


def normalizar(expediente: Dict[str, Any]) -> Dict[str, Any]:
    fuentes = expediente["fuentes"]
    meses = meses_del_periodo(expediente["periodo"]["hasta"])
    corte = a_fecha(expediente["corte"])  # validado antes en evaluar.validar
    estados = {k: v.get("estado", FALLIDA) for k, v in fuentes.items()}
    fa_partes = fuentes.get("FA", {}).get("partes") or {}
    fa_crudo = fuentes.get("FA", {}).get("crudo")
    if not fa_partes and estados.get("FA") == CONECTADA and isinstance(fa_crudo, dict):
        # 0.5.3: Fapro conectada sin el estado de cada parte (`partes: {}`): se deduce de lo que trae el crudo,
        # en vez de dar todas por caídas (botaba G1 y G2 con los datos presentes)
        fa_partes = {k: (CONECTADA if v not in (None, "", [], {}) else VACIA) for k, v in fa_crudo.items()}
    dec = (fuentes.get("DEC") or {}).get("crudo") or {}
    kyc = (fuentes.get("KYC") or {}).get("crudo") or {}
    pk = payku(fuentes["PK"], meses) if estados.get("PK") == CONECTADA else None
    fa = fapro(fuentes["FA"], meses, fa_partes) if estados.get("FA") != FALLIDA else None
    er = erp(fuentes["ERP"], meses, corte) if estados.get("ERP") == CONECTADA else None
    ba = (banco(fuentes["BA"], meses, (expediente.get("pyme") or {}).get("rut"))
          if estados.get("BA") == CONECTADA else None)
    meses = recortar_historia(meses, pk, fa, er, ba)
    return {
        "corte": corte.isoformat(),
        "meses_con_datos": max((pk or {}).get("meses_con_cobros") or 0, (fa or {}).get("meses_con_ventas") or 0,
                               (er or {}).get("meses_con_documentos") or 0,
                               (ba or {}).get("meses_con_movimientos") or 0),
        "meses": meses,
        "estados": estados,
        "motivos": {k: v.get("motivo") for k, v in fuentes.items()},
        "pyme": expediente["pyme"],
        "dec": {"monto_solicitado": a_clp(dec.get("monto_solicitado")), "plazo_meses": a_meses(dec.get("plazo_meses")),
                "destino_fondos": dec.get("destino_fondos"), "rubro": dec.get("rubro"),
                # opcionales (declarados por la pyme): deuda financiera total, cuotas que ya paga y garantía
                "deuda_financiera": a_clp(dec.get("deuda_financiera")),
                "cuotas_vigentes_mes": a_clp(dec.get("cuotas_vigentes_mes")),
                "garantia_valor": a_clp(dec.get("garantia_valor")), "garantia_tipo": dec.get("garantia_tipo")},
        "kyc": {"kyc_ok": si_no(kyc.get("kyc_ok")), "representante_rut": (kyc.get("representante") or {}).get("rut")},
        "pk": pk,
        "fa": fa,
        "erp": er,
        "ba": ba,
        "cr": croma(fuentes["CR"]) if estados.get("CR") == CONECTADA else None,
    }
