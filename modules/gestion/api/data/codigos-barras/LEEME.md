# Volcados de códigos de barras (semilla del diccionario)

Lo que las bases abiertas de la familia **Open Food Facts** saben de productos
chilenos (código con prefijo 780 o país Chile), filtrado el 16-08-2026:

| Archivo | Base | Para qué sirve |
|---|---|---|
| `openfoodfacts.jsonl` | Open Food Facts | Alimentos y bebidas |
| `openbeautyfacts.jsonl` | Open Beauty Facts | Cosmética y aseo personal |
| `openpetfoodfacts.jsonl` | Open Pet Food Facts | Comida de mascotas |
| `openproductsfacts.jsonl` | Open Products Facts | Hogar, limpieza, lo demás |

Cada línea: `{"ean","nombre","marca","base"}`. Se cargan con

```bash
npm run semillar:codigos -- data/codigos-barras/*.jsonl
```

contra la base que diga `DATABASE_URL`. **Nunca pisa lo que ya está** (lo que
cargó un cliente vale más que el volcado); correrlo dos veces no cambia nada.

**Licencia:** los datos son de Open Food Facts y sus proyectos hermanos, bajo
la Open Database License (ODbL). Se usan tal cual, con atribución. Lo que
nuestros clientes agregan queda en la base propia con `fuente = 'comunidad'`.

Cómo se regeneran: las cuatro desde su CSV completo
(`https://static.<base>.org/data/en.<base>.org.products.csv.gz`), en streaming
(`curl | gunzip | filtro`), quedándose con código 780 o país Chile. El de
alimentos pesa 1,3 GB comprimido y trae 4,5 millones de filas: de ahí salen
los ~9.600 chilenos. La API pública NO sirve para esto: a los anónimos les
corta la búsqueda en la página 10 (1.000 productos).

Cantidades al 16-08-2026: alimentos 9.658 · cosmética 136 · mascotas 9 · otros 31.
