#!/usr/bin/env bash
# Hook PreToolUse (Bash): cuando Claude va a hacer git push, recomienda /listo
# y pide confirmación si falta algo de lo que /listo hace.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

input="$(cat)"
printf '%s' "$input" | grep -q 'git[^"]*push' || exit 0

issues="$(listo_issues)"
if [ -n "$issues" ]; then
  reason="Antes de git push se recomienda correr /listo (prueba, actualiza TODO.md y hace commit con prefijo). Falta:
$(printf '%s\n' "$issues" | sed 's/^/- /')
¿Subir igual?"
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"%s"}}\n' "$(json_escape "$reason")"
fi
exit 0
