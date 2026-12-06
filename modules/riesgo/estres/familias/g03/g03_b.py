import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import base
base.limpiar("G03", "b")

# (n, slug, mes_hueco, fuentes, rubro, ventas, aviso)
CASOS = [
    (1, "hueco-un-mes-erp", "2026-04", ["ERP"], "comercio", 9_000_000, "advertir"),
    (2, "hueco-un-mes-payku", "2026-06", ["PK"], "almacen", 4_000_000, "advertir"),
    (3, "hueco-un-mes-banco", "2026-02", ["BA"], "ferreteria", 12_000_000, "advertir"),
    (4, "hueco-un-mes-sii", "2026-08", ["FA"], "servicios_ti", 7_000_000, "advertir"),
    (5, "hueco-un-mes-todas", "2026-05", ["ERP", "PK", "BA", "FA"], "restaurante", 8_000_000, "advertir"),
]
NOMBRE = {"ERP": "ERP", "PK": "Payku", "BA": "banco", "FA": "SII"}

for n, slug, mes, fuentes, rubro, ventas, aviso in CASOS:
    r = base.nuevo_set("G03", "b", n, slug, rubro=rubro, ventas=ventas, semilla=330 + n)
    c = r["carpeta"]
    base.recortar_meses(c, [mes], fuentes=fuentes)
    lista = ", ".join(NOMBRE[f] for f in fuentes)
    todas = len(fuentes) > 1
    defectos = [{"tipo": "hueco_meses", "fuente": ("varias" if todas else fuentes[0]), "campo": None,
                 "detalle": f"se borra {mes} (mes intermedio de 13) en {lista}; el resto de la historia queda intacto"}]
    base.escribir_meta(
        r, complejidad="baja",
        descripcion=f"Pyme de {rubro} limpia con un hueco de 1 mes ({mes}) en {lista}.",
        defectos=defectos,
        esperado={"excepcion": None, "aviso": aviso,
                  "nota": (f"mes {mes} sin datos en todas las fuentes de flujo: advertir hueco y no tratarlo como venta cero" if todas
                           else f"{NOMBRE[fuentes[0]]} sin {mes} mientras las otras fuentes lo tienen: advertir inconsistencia entre fuentes y no tratar el mes como venta cero")})
