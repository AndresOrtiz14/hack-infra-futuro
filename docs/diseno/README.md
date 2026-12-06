# Apta · sistema de diseño

Nombre provisorio del producto: **Apta** ("tu pyme, apta para crédito"). Domingo 6-dic, ~05:15. Minimalista: negro y blanco con detalles en **morado y amarillo** (paleta del 06-12, ~09:10: `#000000` `#FFFFFF` `#F8F32B` `#9D69A3`; reemplaza al azul y al rosado). Lo armó Andrés con Claude para que el front parta con todo decidido.

- `apta.css`: tokens y componentes base para **Tailwind v4** (el mismo stack que `modules/gestion/web`).
- `vista-previa.html`: todas las piezas armadas con el caso de la panadería. Ábrela en el navegador, sin instalar nada.
- `tema-neu.css`: **el estilo que usa hoy el front** (copia de `modules/web/src/tema-neu.css`). Es una capa encima de `apta.css`. `vista-previa.html` ya lo trae puesto.

## Estilo actual del front (desde el 06-12)
Andrés lo eligió en `/estilos`: **neumorphism con botones glass**, y Danilo pidió un **fondo con destellos de color** detrás de todo. En la app se prende con `config.tema = 'neu'` y `config.fondoDestellos` (`modules/web/src/config.ts`). Las reglas de abajo siguen valiendo, salvo dos cosas que cambian: **ahora hay sombras** (el relieve) y **la portada ya no es negra**.

| Token | Valor | Uso |
|---|---|---|
| Fondo | `#e6eaf0` | Fondo de la página y de cada tarjeta (la tarjeta es del mismo gris; se separa con la sombra) |
| Luz / sombra | `#ffffff` / `#c3c8d0` | Las dos sombras del relieve |
| Tinta fuerte | `#000000` | Títulos y cifras |
| Tinta | `#2a2f3a` | Texto |
| Tinta suave | `#5b6270` | Notas, etiquetas, botones fantasma |
| Línea | `#d3d8e0` | Separadores |
| Morado | `#9d69a3` (suave `#f3ecf4`, línea `#dcc8de`) | Validada, Payku, paso actual, opción elegida, barras, punto del logo |
| Amarillo | `#fcf8a0`, pastel (línea `#ece67a`). Sale del `#F8F32B` de la paleta, suavizado el 06-12 porque era muy chillón | Explicada, diferencias, fuente de las cifras, ✓ del logo, burbuja de la repregunta. **Siempre de fondo con texto negro encima, nunca como texto** (sobre blanco o gris no se lee) |

Contraste: el morado sobre blanco da 4,2:1 y sobre el gris `#e6eaf0` un poco menos. Úsalo en texto de 16 px o más, en negrita, o como relleno; para texto chico va negro.

- **En relieve** (sombra `8px 8px 18px #c3c8d0, -8px -8px 18px #fff`): tarjetas (radio 22 px), portada (28 px), pasos, íconos de fuentes, opciones de monto.
- **Hundido** (la misma sombra, `inset`, 4 px): chips, campos (radio 14 px), barras de puntaje y de cruce, el paso actual y la opción elegida.
- **Botones glass, en píldora** (radio 999 px): primario negro al 85 % con desenfoque y sombra `0 8px 24px rgba(10,10,10,.2)`, que al pasar el mouse sube 2 px con un brillo morado; secundario blanco al 50 % con borde blanco.
- **Destellos**: tres manchas difusas fijas detrás de todo: morado `rgba(157,105,163,.4)` arriba a la izquierda, amarillo `rgba(248,243,43,.25)` a la derecha y lila `rgba(220,200,222,.8)` abajo, con 30 px de desenfoque. La barra de arriba es de vidrio y las deja ver.
- Letras sin cambio: **Geist** (títulos en 600, con letra apretada) y **JetBrains Mono** para el trace.

## Para presentaciones (Canva, Slides o PPT)
Lo mismo que la app, simplificado, porque Canva no hace dos sombras:
- **Fondo**: `#e6eaf0` con 2 o 3 círculos grandes y muy difuminados (morado `#9d69a3`, amarillo `#f8f32b` al 20–25 %, lila `#dcc8de`; morado y lila al 40 %). O directo la imagen `fondo-laminas.png` (1600×900, la misma que usa la presentación de apoyo).
- **Tarjetas**: rectángulo `#e6eaf0`, esquinas de 22 px, sombra suave hacia abajo a la derecha (gris `#c3c8d0`, desenfoque alto). Sin borde.
- **Texto**: títulos en Geist 600 color `#000000`; cuerpo en Geist 400 `#2a2f3a`; notas en `#5b6270`. Si no está Geist, usar Inter.
- **Cifras grandes** en `#000000`, con la fuente debajo en una píldora amarilla `#fcf8a0` con texto negro. Igual que en la app, ninguna cifra sin su fuente.
- **Acentos**: morado `#9d69a3` para lo validado y lo que avanza; amarillo `#fcf8a0` (de fondo, como resaltador) para diferencias y lo explicado. Nunca de adorno, y nunca texto amarillo.
- **Botón o llamado**: píldora negra con texto blanco.
- Logo: "apta." en negro con el punto morado y, a la izquierda, el cuadrado negro con la «a» amarilla que termina en ✓ (`logo.svg`, `logo.png`).

## Cómo usarlo en el front
1. Copia `apta.css` a `modules/web/src/apta.css`.
2. En `src/index.css` pon `@import "tailwindcss";` y después `@import "./apta.css";`.
3. Copia las letras de `modules/gestion/web/src/assets/letras/` a `modules/web/src/assets/letras/`. Son locales a propósito: con Google Fonts la portada tardaba ~4 s en 4G.
4. Clases de Tailwind que quedan disponibles: `bg-negro`, `text-azul` (hoy morado), `bg-rosa-vivo` (hoy amarillo; los nombres de los tokens no cambiaron para no tocar las pantallas), `text-tinta-suave`, `border-linea`, `bg-validada-bg`, `text-fuente-payku`, `text-cifra`, etc.
5. Componentes base, como clases: `.btn .btn-primario | .btn-secundario | .btn-fantasma`, `.tarjeta`, `.chip .chip-validada | .chip-explicada | .chip-abierta`, `.fuente`, `.trace`.

## Las 6 reglas
1. **Nada bajo 14 px.** Las dueñas de pyme tienen 50, 60 y 70 años. Botones de 44 px de alto como mínimo.
2. **Un solo botón primario por pantalla**: el que avanza el flujo. El secundario vuelve o salta.
3. **Ningún dato sin fuente.** Cada número lleva al lado su chip `.fuente` (SII, Payku, banco, sistema de ventas o "declarado por la pyme") con fecha o período. Es lo que sostiene la parte de complejidad técnica frente al jurado.
4. **Cada duda tiene uno de tres estados:** validada (morado), explicada por la pyme (amarillo con texto negro), abierta (negro con borde punteado).
5. **Una tinta por fuente** en el cruce de fuentes: declarado negro, SII gris, Payku morado, banco amarillo, ventas gris claro. La diferencia que el agente va a preguntar se marca en amarillo.
6. **Números en `tabular-nums`**, montos con punto de miles y "M" para millones: `$7,9 M`.

## Marca (minimalista, base de `apta.css`; con el tema actual mandan las diferencias de arriba)
- **Blanco y negro.** Fondo blanco, texto y botón primario negros, portada negra. Bordes de 1 px, sin sombras, radios chicos.
- **Detalles en morado (`#9d69a3`) y amarillo (`#fcf8a0`)**, siempre con significado: morado = validada, Payku y foco; amarillo = explicada y diferencias, de fondo con texto negro. Nunca de adorno.
- Letras: **Geist** en todo (títulos en 600 con letra apretada) y **JetBrains Mono** en el trace y los ID anónimos.
- Logo: "apta." en minúscula, con el punto en morado y, en un cuadrado negro, una «a» amarilla cuyo trazo derecho baja y sube en ✓ (elegido el 06-12 entre 4 opciones; también es el favicon). Archivos: `logo.svg` y `logo.png` (512 px). Está en SVG dentro de `vista-previa.html`.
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
