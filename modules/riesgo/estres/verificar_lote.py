"""Revisa un lote antes de darlo por hecho.   python3 modules/riesgo/estres/verificar_lote.py P01-a | --todos

Corre el script del lote dos veces (mismos bytes), y revisa: 5 sets con la mezcla de complejidad del lote, meta.json
válido, cargar() funciona (o falla con la excepción declarada), tamaño, y en precisión: 7 fuentes conectadas, monto,
sin mutadores y gemelos del mismo lote. Responde OK o la lista de fallas. No evalúa el modelo."""
import json
import os
import subprocess
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import base  # noqa: E402

MAX_SET_MB, MAX_LOTE_MB = 40, 120


def _tam(carpeta):
    return sum(os.path.getsize(os.path.join(r, a)) for r, _, fs in os.walk(carpeta) for a in fs) / 1e6


def _sets(fam, lote):
    raiz = base.carpeta_familia(fam)
    if not os.path.isdir(raiz):
        return []
    return sorted(os.path.join(raiz, d) for d in os.listdir(raiz) if d.startswith(f"{fam}-{lote}"))


def verificar(clave):
    fam, lote = clave.split("-")
    fallas = []
    script = os.path.join(AQUI, "familias", fam.lower(), f"{fam.lower()}_{lote}.py")
    if not os.path.exists(script):
        return [f"falta {os.path.relpath(script, AQUI)}"]
    hashes = []
    for _ in range(2):
        r = subprocess.run([sys.executable, script], capture_output=True, text=True, timeout=600)
        if r.returncode:
            return [f"el script falla: {r.stderr.strip()[-800:]}"]
        hashes.append({os.path.basename(s): base.hash_carpeta(s) for s in _sets(fam, lote)})
    if hashes[0] != hashes[1]:
        fallas.append("dos corridas dan bytes distintos (usa la perilla semilla, no random sin semilla ni la hora)")
    sets = _sets(fam, lote)
    ids = sorted(os.path.basename(s)[:len(fam) + 3] for s in sets)
    esperados = [f"{fam}-{lote}{n}" for n in range(1, 6)]
    if ids != esperados:
        fallas.append(f"sets {ids}; se esperan {esperados}")
    if not os.path.exists(script[:-3] + ".md"):
        fallas.append("falta la tabla .md del lote")
    cplx, total, gemelos = [], 0, 0
    for s in sets:
        nombre = os.path.basename(s)
        tam = _tam(s)
        total += tam
        if tam > MAX_SET_MB:
            fallas.append(f"{nombre}: {tam:.0f} MB (máx {MAX_SET_MB})")
        try:
            meta = json.load(open(os.path.join(s, "meta.json")))
        except Exception as e:  # noqa: BLE001
            fallas.append(f"{nombre}: sin meta.json válido ({e})")
            continue
        cplx.append(meta.get("complejidad"))
        if meta.get("generador", {}).get("base_sha") != base.sha_base():
            fallas.append(f"{nombre}: meta hecho con otro base.py")
        exc_esp = (meta.get("esperado") or {}).get("excepcion")
        try:
            exp = base.cargar(s)
        except Exception as e:  # noqa: BLE001
            if type(e).__name__ != exc_esp:
                fallas.append(f"{nombre}: cargar() lanza {type(e).__name__}: {str(e)[:150]} (esperado: {exc_esp})")
            continue
        if meta["seccion"] == "precision":
            malas = [k for k, v in exp["fuentes"].items() if v.get("estado") != "conectada"]
            if malas:
                fallas.append(f"{nombre}: precisión con fuentes no conectadas {malas}")
            if not (exp["fuentes"]["DEC"]["crudo"] or {}).get("monto_solicitado"):
                fallas.append(f"{nombre}: precisión sin monto")
            if os.path.exists(os.path.join(s, ".mutaciones.json")):
                fallas.append(f"{nombre}: precisión con mutadores")
            g = meta.get("gemelo")
            if g:
                gemelos += 1
                if not any(os.path.basename(x).startswith(g["de"] + "-") for x in sets):
                    fallas.append(f"{nombre}: gemelo de {g['de']}, que no existe en el lote")
    if total > MAX_LOTE_MB:
        fallas.append(f"lote de {total:.0f} MB (máx {MAX_LOTE_MB})")
    if sorted(cplx) != sorted(base.MEZCLA[lote]):
        fallas.append(f"complejidades {sorted(cplx)}; el lote {lote} pide {sorted(base.MEZCLA[lote])}")
    if fam.startswith("P") and gemelos < (3 if fam == "P10" else 1):
        fallas.append(f"gemelos: {gemelos} sets con gemelo (mínimo {3 if fam == 'P10' else 1}: P10 pide un trío y un par)")
    return fallas


if __name__ == "__main__":
    claves = [f"{f}-{l}" for f in base.FAMILIAS for l in base.LOTES] if sys.argv[1:] == ["--todos"] else sys.argv[1:]
    malos = 0
    for c in claves:
        f = verificar(c)
        if f:
            malos += 1
            print(f"FALLA {c}:\n  - " + "\n  - ".join(f))
        else:
            print(f"OK {c}")
    sys.exit(1 if malos else 0)
