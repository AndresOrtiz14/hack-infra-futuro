#!/usr/bin/env bash
# Funciones comunes de los hooks. Sin dependencias (no requiere jq, node ni python).

# Raíz del repo, sin depender del directorio actual ni de CLAUDE_PROJECT_DIR.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 0

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\t/ /g' -e 's/\r//g' \
    | awk 'BEGIN{ORS=""} NR>1{print "\\n"} {print}'
}

# Revisa lo mismo que /listo y escribe un problema por línea. Sin salida = todo en orden.
listo_issues() {
  local dirty upstream range ahead bad
  dirty="$(git status --porcelain 2>/dev/null)"
  if [ -n "$dirty" ]; then
    echo "Hay cambios sin commit ($(printf '%s\n' "$dirty" | wc -l | tr -d ' ') archivos)."
  fi

  if upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null)"; then
    range="$upstream..HEAD"
  else
    range="HEAD"
  fi
  ahead="$(git rev-list --count "$range" 2>/dev/null || echo 0)"
  [ "$ahead" = "0" ] && return 0

  if ! git diff --name-only "$range" 2>/dev/null | grep -qx 'TODO.md' \
     && [ -n "$upstream" ]; then
    echo "TODO.md no se actualizó en los commits por subir."
  fi

  bad="$(git log --format='%s' "$range" 2>/dev/null | grep -v '^\[' | head -3)"
  if [ -n "$bad" ]; then
    echo "Commits sin prefijo de módulo, por ejemplo: $(printf '%s' "$bad" | head -1)"
  fi
}
