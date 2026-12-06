"""Puente al modelo de riesgo de Marco (`modules/riesgo` del repo del equipo), sin tocar su carpeta.

Lee un JSON por la entrada estándar y escribe otro por la salida:
  {"accion": "evaluar", "expediente": {...}}                                   -> evaluar_pyme(expediente)
  {"accion": "aplicar", "evaluacion": {...}, "respuestas": [...], "expediente": {...}}
                                                                               -> aplicar_respuestas(...)
Responde {"ok": true, "data": ...} o {"ok": false, "error": "..."}.

El repo se toma de RIESGO_REPO; por defecto, el mismo repo donde está este archivo (modules/senales/riesgo/). Se corre con `python3 -I`.
"""
import json
import os
import sys


def main() -> None:
    aqui = os.path.dirname(os.path.abspath(__file__))
    repo = os.path.expanduser(os.environ.get("RIESGO_REPO") or os.path.join(aqui, "..", "..", ".."))
    sys.path.insert(0, os.path.join(repo, "modules"))
    try:
        import riesgo  # noqa: E402
        from riesgo.comun import normalizar_nombre  # noqa: E402
    except Exception as e:  # sin el repo no hay modelo: se dice tal cual
        print(json.dumps({"ok": False, "error": f"no se pudo cargar riesgo desde {repo}: {e}"}))
        return

    pedido = json.load(sys.stdin)
    expediente = pedido.get("expediente")
    # Croma compara el nombre buscado ya normalizado (mayúsculas, sin tildes ni puntos) con la parte sancionada.
    if expediente:
        for b in ((expediente.get("fuentes") or {}).get("CR") or {}).get("crudo", {}).get("busquedas") or []:
            b["nombre"] = normalizar_nombre(b.get("nombre") or "")

    try:
        if pedido.get("accion") == "evaluar":
            data = riesgo.evaluar_pyme(expediente)
        elif pedido.get("accion") == "aplicar":
            data = riesgo.aplicar_respuestas(pedido["evaluacion"], pedido.get("respuestas") or [], expediente=expediente)
        else:
            raise ValueError(f"acción desconocida: {pedido.get('accion')!r}")
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}, ensure_ascii=False))
        return
    print(json.dumps({"ok": True, "version": riesgo.VERSION_MODELO, "data": data}, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
