import os, sys, copy
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G09", "b")

INFO = {"nota": "volumen extremo pero legítimo: los totales no cambian, solo se trocean; se califica y se avisa del volumen"}


def trocear_docs(c, k):
    """Cada documento y cada pago del ERP pasa a k piezas de 1/k del monto (totales intactos, volumen x k)."""
    def f(d):
        cr = d["crudo"]
        docs, pagos = [], []
        for x in cr["documentos"]:
            for j in range(k):
                y = copy.deepcopy(x)
                y["id"] = f"{x['id']}-{j}"
                for m in ("neto", "impuesto", "total"):
                    y[m] = round(x[m] / k)
                if x.get("numero_fiscal"):
                    y["numero_fiscal"] = f"{x['numero_fiscal']}{j:03d}"
                docs.append(y)
        for x in cr["pagos"]:
            for j in range(k):
                y = copy.deepcopy(x)
                y["id"] = f"{x['id']}-{j}"
                y["documento"] = f"{x['documento']}-{j}"
                y["monto"] = round(x["monto"] / k)
                pagos.append(y)
        cr["documentos"], cr["pagos"] = docs, pagos
        return None
    return f


def trocear_banco(c, k):
    def f(d):
        movs = []
        for x in d["crudo"]["movimientos"]:
            for j in range(k):
                y = copy.deepcopy(x)
                y["id"] = f"{x['id']}_{j}"
                y["amount"] = round(x["amount"] / k)
                movs.append(y)
        d["crudo"]["movimientos"] = movs
    return f


def trocear_erp_mov(c, k):
    def f(d):
        movs = []
        for x in d["crudo"]["movimientos"]:
            for j in range(k):
                y = copy.deepcopy(x)
                y["monto"] = round(x["monto"] / k)
                movs.append(y)
        d["crudo"]["movimientos"] = movs
    return f


def n_mov(c, f, clave):
    return len(base.leer(c, f)["crudo"]["movimientos"])


def meta(r, desc, defectos, aviso="informar"):
    base.escribir_meta(r, complejidad="baja", descripcion=desc, defectos=defectos,
                       esperado={"excepcion": None, "aviso": aviso, **INFO})


# 1: ERP con miles de documentos (almacén chico, cada documento en 20 piezas)
r = base.copiar_base("B01", "G09", "b", 1, "erp-miles-documentos")
c = r["carpeta"]
base.mutar(c, "ERP", trocear_docs(c, 20))
nd = len(base.leer(c, "ERP")["crudo"]["documentos"])
meta(r, f"Almacén chico con {nd} documentos y sus pagos en el ERP (cada documento original troceado en 20; totales iguales).",
     [{"tipo": "volumen", "fuente": "ERP", "campo": "documentos", "detalle": f"{nd} documentos ERP (x20), montos unitarios 20 veces menores"}])

# 2: banco con 15.000 movimientos (restaurante)
r = base.copiar_base("B06", "G09", "b", 2, "banco-15000-movimientos")
c = r["carpeta"]
n0 = n_mov(c, "BA", "")
k = max(2, -(-15_000 // n0))
base.mutar(c, "BA", trocear_banco(c, k))
nb = n_mov(c, "BA", "")
meta(r, f"Restaurante con {nb} movimientos bancarios (cada abono troceado en {k}; saldos y totales iguales).",
     [{"tipo": "volumen", "fuente": "BA", "campo": "movimientos", "detalle": f"{nb} movimientos en el banco (x{k})"}])

# 3: banco con 15.000 movimientos y truncado a mitad de historia (ferretería grande)
r = base.copiar_base("B05", "G09", "b", 3, "banco-15000-truncado")
c = r["carpeta"]
n0 = n_mov(c, "BA", "")
k = max(2, -(-15_000 // n0))
base.mutar(c, "BA", trocear_banco(c, k))


def truncar(d):
    m = sorted(d["crudo"]["movimientos"], key=lambda x: x["post_date"])
    d["crudo"]["movimientos"] = m[:int(len(m) * 0.55)]
    d["crudo"]["truncado"] = True


base.mutar(c, "BA", truncar)
nb = n_mov(c, "BA", "")
meta(r, f"Ferretería grande con banco de {nb} movimientos que llega truncado (truncado=true): solo cubre los primeros ~7 meses de la ventana.",
     [{"tipo": "volumen", "fuente": "BA", "campo": "movimientos", "detalle": f"banco troceado x{k} (~{n_mov(c,'BA','')*100//55} movimientos completos)"},
      {"tipo": "historia_corta", "fuente": "BA", "campo": "truncado", "detalle": "truncado=true: se pierden los meses recientes del banco"}],
     aviso="advertir")

# 4: construcción con ERP de miles de documentos y miles de movimientos de banco del ERP
r = base.copiar_base("B09", "G09", "b", 4, "erp-documentos-y-movimientos")
c = r["carpeta"]
base.mutar(c, "ERP", trocear_docs(c, 12))
base.mutar(c, "ERP", trocear_erp_mov(c, 40))
cr = base.leer(c, "ERP")["crudo"]
meta(r, f"Constructora con {len(cr['documentos'])} documentos, {len(cr['pagos'])} pagos y {len(cr['movimientos'])} movimientos en el ERP (troceados; totales iguales).",
     [{"tipo": "volumen", "fuente": "ERP", "campo": "documentos", "detalle": f"{len(cr['documentos'])} documentos y {len(cr['pagos'])} pagos (x12)"},
      {"tipo": "volumen", "fuente": "ERP", "campo": "movimientos", "detalle": f"{len(cr['movimientos'])} movimientos ERP (x40)"}])

# 5: comercio con DSCR bajo, ERP con miles de documentos y banco con 15.000 movimientos
r = base.copiar_base("B10", "G09", "b", 5, "erp-y-banco-masivos-dscr-bajo")
c = r["carpeta"]
base.mutar(c, "ERP", trocear_docs(c, 15))
n0 = n_mov(c, "BA", "")
k = max(2, -(-15_000 // n0))
base.mutar(c, "BA", trocear_banco(c, k))
nd, nb = len(base.leer(c, "ERP")["crudo"]["documentos"]), n_mov(c, "BA", "")
meta(r, f"Comercio con DSCR bajo (B10), ERP con {nd} documentos y banco con {nb} movimientos: el volumen no debe tapar el riesgo real.",
     [{"tipo": "volumen", "fuente": "ERP", "campo": "documentos", "detalle": f"{nd} documentos ERP (x15)"},
      {"tipo": "volumen", "fuente": "BA", "campo": "movimientos", "detalle": f"{nb} movimientos bancarios (x{k})"}])
