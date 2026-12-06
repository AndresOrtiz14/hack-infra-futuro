# Apta · sistema de diseño

Nombre provisorio del producto: **Apta** ("tu pyme, apta para crédito"). Domingo 6-dic, ~05:15. Minimalista: blanco y negro con detalles en azul y rosado. Lo armó Andrés con Claude para que el front parta con todo decidido.

- `apta.css`: tokens y componentes base para **Tailwind v4** (el mismo stack que `modules/gestion/web`).
- `vista-previa.html`: todas las piezas armadas con el caso de la panadería. Ábrela en el navegador, sin instalar nada.

## Cómo usarlo en el front
1. Copia `apta.css` a `modules/web/src/apta.css`.
2. En `src/index.css` pon `@import "tailwindcss";` y después `@import "./apta.css";`.
3. Copia las letras de `modules/gestion/web/src/assets/letras/` a `modules/web/src/assets/letras/`. Son locales a propósito: con Google Fonts la portada tardaba ~4 s en 4G.
4. Clases de Tailwind que quedan disponibles: `bg-negro`, `text-azul`, `text-rosa`, `text-tinta-suave`, `border-linea`, `bg-validada-bg`, `text-fuente-payku`, `text-cifra`, etc.
5. Componentes base, como clases: `.btn .btn-primario | .btn-secundario | .btn-fantasma`, `.tarjeta`, `.chip .chip-validada | .chip-explicada | .chip-abierta`, `.fuente`, `.trace`.

## Las 6 reglas
1. **Nada bajo 14 px.** Las dueñas de pyme tienen 50, 60 y 70 años. Botones de 44 px de alto como mínimo.
2. **Un solo botón primario por pantalla**: el que avanza el flujo. El secundario vuelve o salta.
3. **Ningún dato sin fuente.** Cada número lleva al lado su chip `.fuente` (SII, Payku, banco, sistema de ventas o "declarado por la pyme") con fecha o período. Es lo que sostiene la parte de complejidad técnica frente al jurado.
4. **Cada duda tiene uno de tres estados:** validada (azul), explicada por la pyme (rosado), abierta (negro con borde punteado).
5. **Una tinta por fuente** en el cruce de fuentes: declarado negro, SII gris, Payku azul, banco rosado, ventas gris claro. La diferencia que el agente va a preguntar se marca en rosado.
6. **Números en `tabular-nums`**, montos con punto de miles y "M" para millones: `$7,9 M`.

## Marca (minimalista)
- **Blanco y negro.** Fondo blanco, texto y botón primario negros, portada negra. Bordes de 1 px, sin sombras, radios chicos.
- **Detalles en azul (`#2b50f0`) y rosado (`#db2777` / `#ff4fa3`)**, siempre con significado: azul = validada, Payku y foco; rosado = explicada, diferencias y el punto del logo. Nunca de adorno.
- Letras: **Geist** en todo (títulos en 600 con letra apretada) y **JetBrains Mono** en el trace y los ID anónimos.
- Logo: "apta." en minúscula, con el punto en rosado y un ✓ en un cuadrado negro. Está en SVG dentro de `vista-previa.html`.
- Tono: de tú, frases cortas, sin jerga bancaria. "Te falta la cotización del horno", no "documentación pendiente".

## Componentes (en orden del flujo)
| Pantalla | Componentes |
|---|---|
| Portada | Logo, titular, 3 cifras con su fuente, "Soy una pyme" / "Soy un banco" |
| Pyme · todo el flujo | Barra de pasos: Entrar → Socios → Fuentes → Aclarar dudas → Mi perfil → Compartir |
| Fuentes | Tarjeta de dato con fuente, cruce de fuentes con barras y aviso de diferencia |
| Aclarar dudas | Reproductor de la entrevista grabada, burbujas (la repregunta en ámbar), trace a la derecha |
| Mi perfil | Puntaje por área (los 5 factores CMF B-1) con "lo que falta" en una línea, lista de dudas con chip, "Compartir con bancos" |
| Banco | Buscador por rubro, región y monto; tabla con ID anónimo (`pyme_017`) y dudas abiertas; "Abrir ficha" |

Las cifras de la portada y su fuente salen del guion de 3 minutos. Si cambia el nombre, solo se cambian el logo y el `<title>`.
