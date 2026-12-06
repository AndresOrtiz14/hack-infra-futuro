"""Genera seed.sql (schema `requisitos`) desde los JSON de demo/fixtures/requisitos-credito.
Uso: python -I gen_seed.py <carpeta_fixtures>
"""
import json
import sys
from pathlib import Path

base = Path(sys.argv[1])


def lit(v):
    """Literal SQL escapado."""
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, list):  # text[]
        if not v:
            return "ARRAY[]::text[]"
        return "ARRAY[" + ", ".join(lit(str(x)) for x in v) + "]"
    return "'" + str(v).replace("'", "''") + "'"


def jb(obj):
    return lit(json.dumps(obj, ensure_ascii=False)) + "::jsonb"


TABLAS = {
    "financistas": (
        "financistas.json",
        """id text PRIMARY KEY, nombre text NOT NULL, tipo text NOT NULL, producto text NOT NULL,
  segmento text[] NOT NULL, inicio_actividades boolean, antiguedad_meses_min int,
  ventas_uf_min numeric, ventas_uf_max numeric, ventas_clp_mes_min numeric, ser_cliente boolean,
  monto_uf_max numeric, plazo_meses_max int, canal text, verificado boolean NOT NULL, datos jsonb NOT NULL""",
        lambda d: [d["id"], d["nombre"], d["tipo"], d["producto"], d["segmento"],
                   d["requisitos"]["inicio_actividades"], d["requisitos"]["antiguedad_meses_min"],
                   d["requisitos"]["ventas_uf_min"], d["requisitos"]["ventas_uf_max"],
                   d["requisitos"]["ventas_clp_mes_min"], d["requisitos"]["ser_cliente"],
                   d["monto_uf_max"], d["plazo_meses_max"], d["canal"], d["verificado"]],
        "id, nombre, tipo, producto, segmento, inicio_actividades, antiguedad_meses_min, ventas_uf_min, ventas_uf_max, ventas_clp_mes_min, ser_cliente, monto_uf_max, plazo_meses_max, canal, verificado",
    ),
    "checklist": (
        "checklist.json",
        """id text PRIMARY KEY, orden int NOT NULL, tipo text NOT NULL, item text NOT NULL, regla text NOT NULL,
  regla_maquina jsonb, area text NOT NULL, fuente_dato text[] NOT NULL, mensaje_si_falla text NOT NULL,
  verificado boolean NOT NULL, datos jsonb NOT NULL""",
        lambda d: [d["id"], d["orden"], d["tipo"], d["item"], d["regla"], ("JSONB", d["regla_maquina"]),
                   d["area"], d["fuente_dato"], d["mensaje_si_falla"], d["verificado"]],
        "id, orden, tipo, item, regla, regla_maquina, area, fuente_dato, mensaje_si_falla, verificado",
    ),
    "areas": (
        "areas.json",
        """id text PRIMARY KEY, nombre text NOT NULL, factor_cmf text, peso_sugerido int NOT NULL,
  peso_es_hipotesis boolean NOT NULL, datos jsonb NOT NULL""",
        lambda d: [d["id"], d["nombre"], d["factor_cmf"], d["peso_sugerido"], d["peso_es_hipotesis"]],
        "id, nombre, factor_cmf, peso_sugerido, peso_es_hipotesis",
    ),
    "preguntas_entrevista": (
        "preguntas_entrevista.json",
        """id text PRIMARY KEY, area text NOT NULL, pregunta text NOT NULL, por_que_la_hacen text,
  que_buscan_en_la_respuesta text, repregunta_si text, es_inferencia boolean NOT NULL, datos jsonb NOT NULL""",
        lambda d: [d["id"], d["area"], d["pregunta"], d["por_que_la_hacen"], d["que_buscan_en_la_respuesta"],
                   d["repregunta_si"], d["es_inferencia"]],
        "id, area, pregunta, por_que_la_hacen, que_buscan_en_la_respuesta, repregunta_si, es_inferencia",
    ),
    "fuentes_documentos": (
        "fuentes_documentos.json",
        """id text PRIMARY KEY, documento text NOT NULL, quien_lo_emite text, como_obtenerlo text, costo text,
  vigencia text, puede_pedirlo_un_tercero text, verificado boolean NOT NULL, datos jsonb NOT NULL""",
        lambda d: [d["id"], d["documento"], d["quien_lo_emite"], d["como_obtenerlo"], d["costo"],
                   d["vigencia"], d["puede_pedirlo_un_tercero"], d["verificado"]],
        "id, documento, quien_lo_emite, como_obtenerlo, costo, vigencia, puede_pedirlo_un_tercero, verificado",
    ),
}

out = [
    "-- Generado por gen_seed.py desde los JSON de esta carpeta. No editar a mano.",
    "-- Investigación: 6-dic-2026. Idempotente: borra y recrea las tablas del schema requisitos.",
    "BEGIN;",
    "CREATE SCHEMA IF NOT EXISTS requisitos;",
]
conteos = {}
for tabla, (archivo, cols_ddl, fila, cols) in TABLAS.items():
    datos = json.loads((base / archivo).read_text(encoding="utf-8"))
    conteos[tabla] = len(datos)
    out.append(f"\nDROP TABLE IF EXISTS requisitos.{tabla};")
    out.append(f"CREATE TABLE requisitos.{tabla} (\n  {cols_ddl}\n);")
    for d in datos:
        vals = []
        for v in fila(d):
            if isinstance(v, tuple) and v[0] == "JSONB":
                vals.append("NULL" if v[1] is None else jb(v[1]))
            else:
                vals.append(lit(v))
        vals.append(jb(d))
        out.append(f"INSERT INTO requisitos.{tabla} ({cols}, datos) VALUES ({', '.join(vals)});")
out.append("\nCOMMIT;")
(base / "seed.sql").write_text("\n".join(out) + "\n", encoding="utf-8")
print(json.dumps(conteos))
