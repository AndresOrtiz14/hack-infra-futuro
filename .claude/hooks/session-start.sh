#!/usr/bin/env bash
# Hook SessionStart: sincroniza el repo y le da a Claude el contexto del equipo.
# Lo que se imprime aquí entra como contexto de Claude al abrir la sesión.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# Activa el aviso de git push también fuera de Claude Code (terminal, VS Code).
git config core.hooksPath .githooks 2>/dev/null

export GIT_SSH_COMMAND="ssh -o ConnectTimeout=5 -o BatchMode=yes"
export GIT_TERMINAL_PROMPT=0
GITNET="-c http.lowSpeedLimit=1000 -c http.lowSpeedTime=8"

sync_status="sin remoto configurado"
if git remote | grep -q .; then
  if git $GITNET fetch --quiet 2>/dev/null; then
    behind="$(git rev-list --count 'HEAD..@{u}' 2>/dev/null || echo 0)"
    if [ "$behind" = "0" ]; then
      sync_status="al día"
    elif [ -n "$(git status --porcelain)" ]; then
      sync_status="hay $behind commits nuevos en remoto, pero tienes cambios sin commit: ciérralos (di 'listo') y luego trae lo último"
    elif git $GITNET pull --rebase --quiet 2>/dev/null; then
      sync_status="se trajeron $behind commits nuevos"
    else
      git rebase --abort 2>/dev/null
      sync_status="no se pudo traer lo último por un conflicto; resolverlo antes de seguir"
    fi
  else
    sync_status="sin conexión al remoto; se trabaja con la copia local"
  fi
fi

echo "## Contexto automático del repo (hook de inicio de sesión)"
echo "- Sincronización: $sync_status"
echo
echo "### Últimos commits"
git log --oneline -8 2>/dev/null
echo
echo "### En curso y pendiente (TODO.md)"
awk '/^## (Esta noche|En curso)/{p=1} /^## Hecho/{p=0} p' TODO.md 2>/dev/null | grep -v '^\s*$'
echo
echo "### Últimas decisiones (DECISIONS.md)"
grep '^| D-' DECISIONS.md 2>/dev/null | tail -4
echo
echo "### Quién soy"
if [ -f CLAUDE.local.md ]; then
  cat CLAUDE.local.md
else
  echo "FALTA CLAUDE.local.md: pregúntale a la persona si es P1, P2, P3 o P4 y qué módulos tiene, y crea el archivo con una línea como 'Soy P2 (Nombre), núcleo del agente. Mis módulos: modules/agente'."
fi
echo
echo "Instrucción: en tu primera respuesta de esta sesión, resume en 3 líneas qué cambió, qué está en curso y qué le toca a esta persona."
exit 0
