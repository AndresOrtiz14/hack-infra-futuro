#!/usr/bin/env bash
# Crea en hack-postgres (puerto 5434) la base de la fidelización, junto a la de gestión.
# Un solo Postgres para todo el sistema: cada parte con su base. Se puede correr de nuevo.
set -euo pipefail
docker exec hack-postgres psql -U gestio -d gestio -tc "SELECT 1 FROM pg_database WHERE datname='fidelizacion'" | grep -q 1 \
  || docker exec hack-postgres psql -U gestio -d gestio -c "CREATE DATABASE fidelizacion"
echo "Bases listas: gestio y fidelizacion en localhost:5434"
