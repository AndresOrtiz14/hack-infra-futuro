import os, sys, copy
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G09", "e")

MESES_CORTOS = ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05"]


def multiplicar(lista, veces, campo_id=None):
    """Repite la lista `veces` veces (copias con id distinto si hay campo_id)."""
    out = list(lista)
    for k in range(1, veces):
        for x in lista:
            y = copy.deepcopy(x)
            if campo_id and y.get(campo_id) is not None:
                y[campo_id] = f"{y[campo_id]}-x{k}"
            out.append(y)
    return out


def meta(r, desc, defectos, aviso, nota):
    base.escribir_meta(r, complejidad="alta", descripcion=desc, defectos=defectos,
                       esperado={"excepcion": None, "aviso": aviso, "nota": nota})


# 1: 20.000 transacciones Payku + historia corta (6 meses) + ERP fallida
r = base.nuevo_set("G09", "e", 1, "pk-20000-historia-corta-erp-caido", rubro="restaurante", ventas=15_000_000,
                   pk_share=0.8, n_transacciones=20_000, n_meses=6, semilla=9051)
c = r["carpeta"]
base.poner_estado(c, "ERP", "fallida", "timeout")
meta(r, "Restaurante con 20.000 transacciones Payku en solo 6 meses de historia y el ERP caído por timeout.",
     [{"tipo": "volumen", "fuente": "PK", "campo": "transacciones", "detalle": "20.000 transacciones en 6 meses"},
      {"tipo": "historia_corta", "fuente": "varias", "campo": None, "detalle": "n_meses=6"},
      {"tipo": "fuente_fallida", "fuente": "ERP", "campo": None, "detalle": "estado fallida, motivo timeout"}],
     "advertir", "calificar con alerta de historia corta y ERP caído; el volumen no debe ocultarlos")

# 2: banco con 15.000 movimientos + Payku vacía + FA fallida
r = base.nuevo_set("G09", "e", 2, "banco-15000-pk-vacia-fa-caida", rubro="comercio", ventas=20_000_000,
                   n_transacciones=3_000, semilla=9052)
c = r["carpeta"]
base.mutar(c, "BA", lambda d: d["crudo"].__setitem__(
    "movimientos", multiplicar(d["crudo"]["movimientos"], max(1, 15_000 // max(1, len(d["crudo"]["movimientos"])) + 1))[:15_000]))
base.poner_estado(c, "PK", "vacia", "sin transacciones", vaciar=True)
base.poner_estado(c, "FA", "fallida", "http_500")
meta(r, "Comercio con 15.000 movimientos bancarios, Payku vacía y FA caída con http_500.",
     [{"tipo": "volumen", "fuente": "BA", "campo": "movimientos", "detalle": "15.000 movimientos bancarios"},
      {"tipo": "fuente_vacia", "fuente": "PK", "campo": None, "detalle": "Payku vacía"},
      {"tipo": "fuente_fallida", "fuente": "FA", "campo": None, "detalle": "http_500"}],
     "advertir", "calificar con alerta por dos fuentes sin datos; el banco enorme no compensa la falta de Payku y FA")

# 3: miles de documentos ERP + historia corta recortada + Croma fallida
r = base.nuevo_set("G09", "e", 3, "erp-miles-docs-historia-corta-cr-caido", rubro="ferreteria", ventas=40_000_000,
                   n_transacciones=8_000, semilla=9053)
c = r["carpeta"]
base.mutar(c, "ERP", lambda d: d["crudo"].__setitem__(
    "documentos", multiplicar(d["crudo"]["documentos"], 10, "id")))
base.recortar_meses(c, ["2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05"])
base.poner_estado(c, "CR", "fallida", "credenciales")
meta(r, "Ferretería con documentos ERP multiplicados por 10, 7 meses de historia recortados y Croma caída por credenciales.",
     [{"tipo": "volumen", "fuente": "ERP", "campo": "documentos", "detalle": "documentos ERP x10 (ids con sufijo)"},
      {"tipo": "historia_corta", "fuente": "varias", "campo": None, "detalle": "recortados 2025-11 a 2026-05"},
      {"tipo": "fuente_fallida", "fuente": "CR", "campo": None, "detalle": "credenciales"}],
     "advertir", "calificar con alerta de historia corta y Croma sin consultar")

# 4: ventas 4.000 M + 5 meses + ERP y BA fallidas
r = base.nuevo_set("G09", "e", 4, "ventas-4000m-5-meses-erp-ba-caidos", rubro="ferreteria", ventas=4_000_000_000,
                   monto_rel=0.5, n_transacciones=20_000, n_meses=5, semilla=9054)
c = r["carpeta"]
base.poner_estado(c, "ERP", "fallida", "http_500")
base.poner_estado(c, "BA", "fallida", "timeout")
meta(r, "Ferretería de 4.000 millones al mes con 20.000 transacciones, solo 5 meses de historia y ERP y banco caídos.",
     [{"tipo": "volumen", "fuente": "PK", "campo": "transacciones", "detalle": "20.000 transacciones, ventas 4.000 M/mes"},
      {"tipo": "historia_corta", "fuente": "varias", "campo": None, "detalle": "n_meses=5"},
      {"tipo": "fuente_fallida", "fuente": "ERP", "campo": None, "detalle": "http_500"},
      {"tipo": "fuente_fallida", "fuente": "BA", "campo": None, "detalle": "timeout"}],
     "advertir", "escala 1000x mayor con poca historia y sin ERP ni banco: alerta visible, no calificar con confianza")

# 5: Payku 20.000 tx duplicadas + historia corta + FA vacía
r = base.nuevo_set("G09", "e", 5, "pk-duplicado-historia-corta-fa-vacia", rubro="almacen", ventas=30_000_000,
                   pk_share=0.8, n_transacciones=10_000, n_meses=6, semilla=9055)
c = r["carpeta"]
base.mutar(c, "PK", lambda d: d["crudo"].__setitem__(
    "transacciones", d["crudo"]["transacciones"] + copy.deepcopy(d["crudo"]["transacciones"])))
base.poner_estado(c, "FA", "vacia", "sin datos", vaciar=True)
meta(r, "Almacén con 10.000 transacciones Payku duplicadas exactas (20.000 filas, mismos ids), 6 meses de historia y FA vacía.",
     [{"tipo": "volumen", "fuente": "PK", "campo": "transacciones", "detalle": "20.000 filas por duplicado"},
      {"tipo": "duplicado", "fuente": "PK", "campo": "id", "detalle": "cada transacción repetida con el mismo id"},
      {"tipo": "historia_corta", "fuente": "varias", "campo": None, "detalle": "n_meses=6"},
      {"tipo": "fuente_vacia", "fuente": "FA", "campo": None, "detalle": "FA vacía"}],
     "advertir", "el doble conteo infla las ventas Payku: alerta de duplicados, historia corta y FA sin datos")
