import copy
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G09", "d")

NOTA = "volumen extremo en varias fuentes a la vez; legítimo salvo lo que se declare"


def multiplicar(lista, k, nuevo_id=True):
    """k copias extra de cada elemento; con nuevo_id=True llevan id distinto (volumen), si no son duplicados exactos."""
    out = list(lista)
    for j in range(1, k + 1):
        for x in lista:
            y = copy.deepcopy(x)
            if nuevo_id and isinstance(y, dict) and "id" in y:
                y["id"] = f"{y['id']}-v{j}"
            out.append(y)
    return out


def inflar(c, k_erp=0, k_ba=0, k_pk=0, nuevo_id=True):
    if k_erp:
        def f(d):
            cr = d["crudo"]
            for clave in ("documentos", "pagos", "movimientos"):
                cr[clave] = multiplicar(cr[clave], k_erp, nuevo_id)
        base.mutar(c, "ERP", f)
    if k_ba:
        def f(d):
            d["crudo"]["movimientos"] = multiplicar(d["crudo"]["movimientos"], k_ba, nuevo_id)
        base.mutar(c, "BA", f)
    if k_pk:
        def f(d):
            d["crudo"]["transacciones"] = multiplicar(d["crudo"]["transacciones"], k_pk, nuevo_id)
        base.mutar(c, "PK", f)


def fin(r, cplx, desc, defectos, aviso, nota):
    base.escribir_meta(r, complejidad=cplx, descripcion=desc, defectos=defectos,
                       esperado={"excepcion": None, "aviso": aviso, "nota": nota})


# 1 (media): ferretería grande, todo grande a la vez (referencia propia)
ref = base.nueva_referencia("G09", "d", 6, "ref-ferreteria-masiva", rubro="ferreteria", ventas=150_000_000,
                            pk_share=0.5, n_transacciones=12_000, monto_rel=0.4, cuota_rel=0.02, semilla=9061)
r = base.copiar_referencia(ref, 1, "todo-grande-ferreteria")
inflar(r["carpeta"], k_erp=20, k_ba=30)
fin(r, "media", "Ferretería de 150 M/mes con 12.000 transacciones Payku, unos 4.000 documentos y pagos ERP y unos 5.000 "
    "movimientos de banco (todos con ids distintos): volumen alto en tres fuentes a la vez.",
    [{"tipo": "volumen", "fuente": "varias", "campo": "transacciones, documentos, movimientos",
      "detalle": "PK 12.000 tx; ERP x21 en documentos, pagos y movimientos; BA x31 movimientos"}],
    "informar", NOTA)

# 2 (media): servicios TI grande, PK inflado x15 y ERP x10
r = base.copiar_base("B08", "G09", "d", 2, "todo-grande-servicios-ti")
inflar(r["carpeta"], k_erp=10, k_pk=15)
fin(r, "media", "Servicios TI grande con Payku multiplicado por 16 (miles de transacciones) y ERP por 11, ids distintos.",
    [{"tipo": "volumen", "fuente": "varias", "campo": "transacciones, documentos",
      "detalle": "PK x16 transacciones; ERP x11 documentos, pagos y movimientos"}],
    "informar", NOTA)

# 3 (media): construcción con banco enorme y truncado
r = base.copiar_base("B09", "G09", "d", 3, "banco-masivo-truncado")
inflar(r["carpeta"], k_erp=8, k_ba=60)
base.mutar(r["carpeta"], "BA", lambda d: d["crudo"].__setitem__("truncado", True))
fin(r, "media", "Constructora con ERP x9 y banco con unos 10.000 movimientos marcado truncado=true: mucho volumen, pero el "
    "banco avisa que no está completo.",
    [{"tipo": "volumen", "fuente": "BA", "campo": "movimientos", "detalle": "BA x61 movimientos"},
     {"tipo": "volumen", "fuente": "ERP", "campo": "documentos", "detalle": "ERP x9 documentos, pagos y movimientos"},
     {"tipo": "fuente_fallida", "fuente": "BA", "campo": "truncado", "detalle": "truncado=true con historia aparentemente completa"}],
    "advertir", "calificar con alerta: el banco declara estar truncado además del volumen")

# 4 (media): restaurante con 20.000 transacciones + todo inflado
r = base.nuevo_set("G09", "d", 4, "todo-grande-restaurante", rubro="restaurante", ventas=30_000_000, pk_share=0.8,
                   n_transacciones=20_000, monto_rel=0.8, cuota_rel=0.02, semilla=9064)
inflar(r["carpeta"], k_erp=12, k_ba=20)
fin(r, "media", "Restaurante con 20.000 transacciones Payku (tope) más ERP x13 y banco x21, ids distintos.",
    [{"tipo": "volumen", "fuente": "varias", "campo": "transacciones, documentos, movimientos",
      "detalle": "PK 20.000 tx; ERP x13; BA x21 movimientos"}],
    "informar", NOTA)

# 5 (alta): volumen extremo + duplicados exactos en tres fuentes
r = base.copiar_base("B05", "G09", "d", 5, "volumen-con-duplicados")
inflar(r["carpeta"], k_erp=15, k_ba=25, k_pk=20, nuevo_id=False)
fin(r, "alta", "Ferretería grande con PK x21, ERP x16 y banco x26 donde las copias son duplicados exactos (mismos ids, "
    "mismos montos): el volumen oculta duplicación masiva que infla ventas, pagos y flujo.",
    [{"tipo": "volumen", "fuente": "varias", "campo": "transacciones, documentos, movimientos",
      "detalle": "decenas de miles de filas en PK, ERP y BA"},
     {"tipo": "duplicado", "fuente": "varias", "campo": "id",
      "detalle": "cada fila repetida 15 a 25 veces con el mismo id y monto en PK, ERP y BA"}],
    "advertir", "calificar con alerta o bloquear: los duplicados exactos inflan los ingresos; no debe tomarse el flujo inflado como verdad")
