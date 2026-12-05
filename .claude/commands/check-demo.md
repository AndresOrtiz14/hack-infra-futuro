---
description: Corre los casos del demo y reporta cuáles pasan
---
1. Lee `demo/casos.md` y `docs/demo-guion.md`.
2. Si existe un script de check automatizado (ver Comandos en `CLAUDE.md`), córrelo. Si no, prueba cada caso contra la app que está corriendo (local o desplegada) con su input exacto.
3. Para cada caso informa: OK o FALLA, cuánto tardó y, si falla, qué respondió y la causa probable.
4. Termina con una línea: "Demo completo funcionando: sí/no". Si es sí, sugiere `git tag demo-N`.
No arregles nada en este comando; solo informa.
