"""La copia fija del modelo que se estresa: V6 = 0.5.2, commit e6bf4a1 de origin/Marco.

Todo lo de `estres/` importa `riesgo` desde aquí, no desde `modules/`. Así los 500 sets se generan, verifican y
corren contra el mismo código aunque el repo cambie después. La copia vive en la carpeta ignorada
`modules/riesgo/resultados/estres/modelo-v6/` y se arma una vez con `git archive`.

    from modelo_v6 import riesgo, COMMIT, VERSION
"""
from __future__ import annotations

import io
import os
import subprocess
import sys
import tarfile

COMMIT = "e6bf4a1"
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", "..", ".."))
RESULTADOS = os.path.join(RAIZ, "modules", "riesgo", "resultados", "estres")
COPIA = os.path.join(RESULTADOS, "modelo-v6")

sys.dont_write_bytecode = True


def asegurar_copia() -> str:
    """Crea la copia de e6bf4a1 si no existe. Devuelve la carpeta que contiene el paquete `riesgo`."""
    marca = os.path.join(COPIA, "COMMIT")
    if os.path.exists(os.path.join(COPIA, "riesgo", "__init__.py")) and os.path.exists(marca):
        with open(marca) as f:
            if f.read().strip() == COMMIT:
                return COPIA
    tar = subprocess.run(["git", "-C", RAIZ, "archive", COMMIT, "modules/riesgo"], capture_output=True, check=True)
    os.makedirs(COPIA, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(tar.stdout)) as t:
        miembros = []
        for m in t.getmembers():
            if not m.name.startswith("modules/riesgo/"):
                continue
            m.name = "riesgo/" + m.name[len("modules/riesgo/"):]
            if m.name.startswith("riesgo/resultados/"):
                continue
            miembros.append(m)
        t.extractall(COPIA, members=miembros)
    with open(marca, "w") as f:
        f.write(COMMIT + "\n")
    return COPIA


# ESTRES_MODELO=actual corre contra modules/riesgo tal como está en el árbol de trabajo (para medir una versión
# nueva contra la misma verdad); sin la variable, contra la copia fija de V6.
ACTUAL = os.environ.get("ESTRES_MODELO") == "actual"


def _importar():
    copia = os.path.join(RAIZ, "modules") if ACTUAL else asegurar_copia()
    previo = sys.modules.get("riesgo")
    if previo is not None and not os.path.abspath(previo.__file__).startswith(copia):
        raise ImportError(f"`riesgo` ya estaba importado desde {previo.__file__}; importa modelo_v6 antes")
    if copia not in sys.path:
        sys.path.insert(0, copia)
    import riesgo as r  # noqa: E402
    return r


riesgo = _importar()
from riesgo import evaluar as _evaluar  # noqa: E402

VERSION = _evaluar.VERSION_MODELO
if ACTUAL:
    COMMIT = "árbol de trabajo"
elif VERSION != "0.5.2":
    raise ImportError(f"la copia dice versión {VERSION}; se esperaba 0.5.2 (V6, {COMMIT})")

__all__ = ["riesgo", "COMMIT", "VERSION", "COPIA", "RAIZ", "RESULTADOS"]
