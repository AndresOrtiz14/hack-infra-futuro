#!/usr/bin/env bash
# Hook Stop: al terminar cada respuesta de Claude, avisa (sin bloquear) si hay
# cambios fuera del módulo de la persona o cambios sin commit hace más de 45 minutos.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cat >/dev/null

changed="$(git status --porcelain 2>/dev/null | cut -c4- | sed 's/.* -> //')"
[ -z "$changed" ] && exit 0

msgs=""
mine="$(grep -o 'modules/[A-Za-z0-9_-]*' CLAUDE.local.md 2>/dev/null)"
if [ -n "$mine" ]; then
  outside=""
  while IFS= read -r f; do
    case "$f" in
      shared/*) outside="$outside $f" ;;
      modules/*)
        own=0
        for m in $mine; do case "$f" in "$m"/*|"$m") own=1 ;; esac; done
        [ $own = 0 ] && outside="$outside $f" ;;
    esac
  done <<< "$changed"
  [ -n "$outside" ] && msgs="${msgs}Cambios fuera de tus módulos (coordinar con su dueño):$outside. "
fi

old="$(printf '%s\n' "$changed" | while IFS= read -r f; do [ -e "$f" ] && find "$f" -maxdepth 0 -mmin +45 2>/dev/null; done | head -1)"
[ -n "$old" ] && msgs="${msgs}Hay cambios sin commit de hace más de 45 minutos: di 'listo' para cerrarlos."

[ -n "$msgs" ] && printf '{"systemMessage":"%s"}\n' "$(json_escape "$msgs")"
exit 0
