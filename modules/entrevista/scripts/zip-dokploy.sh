#!/bin/sh
# Arma el zip que se sube a Dokploy (app "entrevista" del proyecto "hackaton", proveedor Drop) con lo que hay
# en el último commit: nada sin commit, ningún .env y ningún node_modules.
# Uso: npm run dokploy:zip -- [destino]    (por defecto /tmp/antesala-dokploy.zip)
# Lleva README.md en la raíz: si el zip tuviera solo la carpeta modules/, Dokploy se la quitaría al descomprimir
# y el Dockerfile no encontraría modules/entrevista.
set -e
destino="${1:-/tmp/antesala-dokploy.zip}"
cd "$(git rev-parse --show-toplevel)"
git archive --format=zip -o "$destino" HEAD README.md modules/riesgo modules/senales modules/analista modules/entrevista modules/web demo/fixtures/pymes ':(exclude)modules/riesgo/diagramas'
echo "Listo: $destino (commit $(git rev-parse --short HEAD))."
echo "En Dokploy: entrevista → General → Drop → sube el zip → Deploy."
