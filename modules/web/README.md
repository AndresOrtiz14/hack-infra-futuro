# modules/web · interfaz del demo de Apta

> **PLANTILLA: pendiente de validación de Danilo.** Lo armó Andrés con Claude el 06-12, a pedido de Danilo (dueño del front), solo para el flujo de botones y la navegación. Danilo valida y cambia lo que quiera; hasta entonces, nada de esto es definitivo.

React 19 + Vite + TypeScript + Tailwind v4 (igual que `modules/gestion/web`), más `react-router-dom`. Sistema de diseño: `docs/diseno/` (copiado a `src/apta.css`; letras locales en `src/assets/letras/`).

## Levantar
```
cd modules/web
npm install
npm run dev        # http://localhost:5180 · corre antes `npm run fixtures`
npm run build      # tsc + vite build (también corre `npm run fixtures`)

# en otra terminal, el servidor que da los datos y la voz (vite le pasa /api, /informe y /demo):
cd modules/entrevista && PUERTO=8791 npm run grabado
```
Desplegado, el servidor de `modules/entrevista` sirve este front ya construido en https://apta.higestio.com (ver su README, «Desplegado en Dokploy»).
`npm run fixtures` corre el modelo de Marco (`modules/riesgo`, Python 3, solo su punto de entrada) con los datos de prueba de la panadería y deja su salida en `src/fixtures/modelo/`. **No se sube al repo** (el `.gitignore` de la raíz protege las pruebas ciegas de riesgo). Para desplegar, la imagen de build necesita Python 3, o hay que decidir con Marco si estos JSON se pueden subir.

## Pantallas → botones → destino
8 pantallas. Un botón primario por pantalla. Arriba: logo (→ `/`), "Pyme / Banco" ("Pyme" lleva al paso en que va la pyme), "Reiniciar demo" y "Salir".

**Login con correo y onboarding (06-12, pedido de Danilo; cambia D-005 "sin login").** La ClaveÚnica no se puede pedir por temas legales, así que la pyme entra con su correo y una contraseña, y después cuenta quién es **una pregunta por pantalla** (`/pyme/datos?p=<id>`, 14 preguntas con barra de avance; Danilo, 06-12): nombre, RUT (revisa el dígito verificador), qué es en la empresa (si no la representa, no sigue), RUT y nombre de la empresa, rubro, región, desde qué año vende, cuánto vende al mes, cómo le pagan, dónde anota sus ventas, cuánto necesita, en cuántos meses y para qué. Las de una sola opción avanzan solas. Parte vacío: la panadería de ejemplo salió de la demo (Danilo, 06-12: la demo corre con don Claudio). Lo declarado viaja con la sesión (`POST /api/sesion {monto, plazoMeses, declarado}`) para que el servidor lo cruce con las fuentes. El banco entra con su correo de trabajo (no personal) y un código de 6 dígitos. Todo simulado, sin claves reales. Las pantallas de entrar y el onboarding tienen el diseño del lienzo (panel negro con la marca a la izquierda, formulario a la derecha) y van sin la barra de arriba. Quien no entró, o la pyme que no contó sus datos, va a esas pantallas (lo decide `componentes/Marco.tsx`). Excepción: "Ver lo que ve el banco" desde el perfil de la pyme abre la ficha sin el login del banco.

**La pyme no ve el trace del agente** (pedido de Andrés el 06-12: no quiere ver datos técnicos). El componente `Trace` sigue en `componentes/piezas.tsx` por si el equipo lo quiere en otro lado; el trace del fixture se usa por dentro para cambiar el estado de cada duda mientras suena la entrevista.

**Animaciones**: entrada escalonada de cada tarjeta, cifras que cuentan, barras que crecen, chips que saltan al cambiar de estado, el ✓ del logo que se dibuja, la onda del audio y un resguardo (`Resguardo.tsx`) para que un error nunca deje la pantalla en blanco. Con "reducir movimiento" activado en el sistema, no se anima nada.

**Dos flujos, uno pagado (06-12, decisión de Danilo).** La entrevista con el agente es gratis y entra solo si los documentos no cuadran entre una fuente y otra. Lo que se paga es la orientación sobre la documentación financiera (`/pyme/orientacion`, paso 4, $10.000 más 1 % del crédito solo si se lo adjudican): cómo te ve un banco, lo que tienes en regla, lo que te falta en orden, dónde tienes más chance (los 3 financistas que más calzan, del servidor) y la ficha completa del que elijas, con tu carpeta. Se paga con Payku por `POST /api/sesion/:id/orientacion` y se lee con `GET` en la misma ruta; en la demo Payku está simulado y queda pagado al tiro. Si el servidor todavía no tiene esa ruta (404), la interfaz simula el pago y no muestra financistas; si Payku falla, no se finge el pago.

**Conectar de verdad, con "Cargar información" (06-12, Danilo).** En `/pyme` se conectan dos fuentes, cada una con su botón. El contrato es el de `modules/entrevista/README.md`, «Empresas reales»:
- **Sistema de ventas (HiGestio) en tiempo real, primero**, con el subdominio del negocio y su código de conexión (`POST /api/sesion/:id/conexion/higestio {subdominio, codigo}`). La llave de integrador la pone el servidor; el código no se guarda en el navegador. Va primero porque, con el mismo RUT, deja conectar el SII sin pedir la clave.
- **SII, vía Fapro, con la Clave SII en nuestra pantalla.** La empresa lee los términos (`GET /api/terminos/sii`, se muestran tal cual), marca "Acepto" y escribe su Clave SII (`POST /api/sesion/:id/conexion/fapro {clave, acepta: true, versionTerminos}`). La clave vive solo en el campo: no va al estado de la demo ni a `localStorage`, y el campo se borra al mandarla. Si Fapro ya tiene los datos, queda conectada (200); si los está bajando (202), la pantalla dice "Leyendo tu SII…" y pregunta a `GET /api/sesion/:id/conexion/fapro` cada 5 s (cada 30 s pasados unos minutos). Si los términos cambiaron de versión (400 `pideTerminos`), los vuelve a traer y pide aceptar de nuevo.
- Los errores del servidor vienen como `{error}` en español simple y se muestran tal cual (clave incorrecta, RUT que el SII no reconoce, falta configurar el servidor, etc.). Lo mismo al crear la sesión (RUT o correo que no sirven) y en Revisión si no hay nada conectado (409).
Payku y el banco (Fintoc) quedan como "Pronto". Con una fuente conectada se puede seguir.

**La voz, apagada para empresas reales.** `/api/token` responde `{token: null, vozApagada: true, motivo}` hasta que Danilo ponga `VOZ_CON_DATOS_REALES=1`: Revisión muestra ese motivo y no la grabación.

**La ficha completa de cada financista y la carpeta (06-12, Danilo).** En la orientación pagada, cada uno de los 3 financistas trae su ficha (`contenido.financistas[].ficha`, de `demo/fixtures/requisitos-credito` de Andrés): lo que pide, garantías, monto y plazo máximos, cómo se pide, los documentos con quién los da, cómo sacarlos, cuánto cuestan y cuánto duran, y de dónde salió cada dato. Desde los datos verificados del 06-12, la ficha parte con qué es en simple (`ficha.en_simple`), dice cuánto cuesta (`ficha.costo`; si es null, que no publica la tasa) y cada documento trae qué es, los pasos para sacarlo y cuánto tarda (`como.en_simple`, `como.pasos`, `como.plazo_entrega`). Con la ficha nueva, "Lo que pide" es la lista en simple de `requisitos.otros` tal cual, sin repetirla con los campos sueltos. `ficha.notas` va plegado como "Para confirmar con el banco". Lo que salió de una fuente secundaria dice "por confirmar"; las notas internas de la investigación ("snippet", "CONFLICTO", "base de Andrés", lo que se quitó, nombres de campos) no se muestran. Arriba de la lista va el aviso que manda el servidor (`contenido.aviso`: es una guía, cada institución decide). La pyme elige uno y se lleva su carpeta: "Descargar mi carpeta" (`GET /api/sesion/:id/carpeta?financista=ID&descargar=1`, un zip con `informe.pdf`, `datos.xlsx` con todo mes a mes y los documentos que subió), "Ver lo que pide el banco" (la misma ruta sin `descargar`, en otra pestaña: requisitos y cómo conseguir cada documento) o "Enviar a mi correo" (`POST /api/sesion/:id/carpeta/enviar {financista, correo}`, con Resend: el PDF y el zip adjuntos). Si el envío falla, falla: no se finge.

**Sin datos de ejemplo (06-12).** `config.respaldoFicticio = false`: si el servidor no responde, la pantalla lo dice ("No pudimos leer tus datos…", con Volver a intentar) en vez de mostrar la panadería, y no hay entrevista grabada (era de la panadería). Con `true` vuelve el respaldo de `datos-fixtures.ts`.

**El banco, en pausa (06-12, pedido de Danilo: primero se termina la pyme).** `config.ladoBanco = false` saca las rutas `/banco`, el cambio Pyme/Banco de la barra, el botón "Soy un banco", los enlaces "¿Eres un banco?" y, en Mi perfil, compartir con bancos y los avisos de un banco. Con `true` vuelve todo tal como estaba.

El mapa de las pantallas de la pyme con su flujo está en `docs/hack-modelo-erp/mapa-pantallas-pyme.html` del repo de Danilo (fuera de este repo).

Los pasos de arriba (Conectar, Revisión, Mi perfil, Orientación) se pueden tocar para ir y volver.

| Pantalla | Botón primario → destino | Otros |
|---|---|---|
| Portada `/` | Empezar → `/pyme` (con el banco prendido: Soy una pyme · Soy un banco) | |
| Pyme · entrar `/pyme/entrar` | Entrar (correo y contraseña, simulados) → `/pyme/datos` | ¿Primera vez? Crea tu cuenta · (banco prendido) ¿Eres un banco? → `/banco/entrar` |
| Pyme · tus datos `/pyme/datos?p=<id>` | Seguir (14 preguntas, una por pantalla) → Conectar mis datos → `/pyme` | ← Atrás · monto en pesos o botones rápidos ($5 a $25 M) y plazo (12, 24 o 36 meses) |
| 1. Conectar `/pyme` | Revisar mis datos → `/pyme/revision` (con una fuente conectada) | Cargar información (HiGestio: subdominio y código) · Acepto estos términos + Clave SII + Cargar información (SII vía Fapro) · Cambiar lo que pide → `/pyme/datos?p=monto` · ← Inicio |
| 2. Revisión `/pyme/revision` | Hablar con el agente (voz en vivo con ElevenLabs; si no hay voz, dice el motivo del servidor) → al terminar: Ver mi perfil → `/pyme/perfil` | Lo que encontramos en cada fuente · Saltar al final · si todo cuadra: Ver mi perfil o Ver la orientación, sin entrevista · ← 1. Conectar · 3. Mi perfil → |
| 3. Mi perfil `/pyme/perfil` | Ver la orientación → `/pyme/orientacion` | Aclarar estas dudas con el agente · ← 2. Revisión · 4. Orientación → · (banco prendido) Compartir con bancos, Aceptar, No por ahora, Ver como banco |
| 4. Orientación `/pyme/orientacion` | Pagar con Payku (simulado) → la misma pantalla con la orientación | Ver todo lo que pide (cambia la ficha) · Descargar mi carpeta · Ver lo que pide el banco · Enviar a mi correo · Aclararlo gratis con el agente → `/pyme/revision` · ← 3. Mi perfil |
| Banco · entrar `/banco/entrar` (en pausa) | Entrar (correo de trabajo y código de 6 dígitos, simulados) → `/banco` | ¿Eres una pyme? → `/pyme/entrar` |
| Banco `/banco` (en pausa) | Buscar | Abrir ficha → `/banco/pyme_017` |
| Ficha `/banco/:id` (en pausa) | Pedir avanzar | Seguir cada semana · Volver |

El estado de la demo (si cada lado entró, qué conectó, si compartió, si el banco pidió avanzar, si aceptó) vive en `localStorage` (`src/estado.tsx`): se puede abrir la pyme y el banco en dos ventanas y cada lado ve lo del otro al instante.

## De dónde salen los datos (`src/datos.ts`, el único archivo que lee datos)
Desde el 06-12, `src/datos.ts` lee del servidor de `modules/entrevista`: crea la sesión con el monto y el plazo elegidos (`POST /api/sesion`), y de ahí salen las fuentes, las dudas, la calificación, el informe y la ficha del banco. La voz en vivo pide el token a `/api/token` y, mientras conversan, el estado de cada duda lo marca el servidor. Si el servidor no responde, con `config.respaldoFicticio = false` (lo de hoy) la pantalla lo dice; con `true` cae a `src/datos-fixtures.ts`, los datos de prueba de abajo.

| Dato | Fixture | Formato |
|---|---|---|
| Áreas, dudas, calificación, ficha del banco, variables | `fixtures/modelo/m<M>-p<P>-primera.json` y `-segunda.json`, uno por monto (1 a 30 M, de a 1 M) y plazo (12, 24, 36): 90 escenarios, ~8 MB, cargados solo cuando se piden. `npm run fixtures` no los regenera si nada de `modules/riesgo` ni de `demo/fixtures/pymes` cambió (forzar con `npm run fixtures -- --forzar`; generarlos toma ~40 s) | **Real**: salida de `evaluar_pyme` y `aplicar_respuestas` de `modules/riesgo` (ver su `CLAUDE.md`). Al elegir otro monto, la interfaz usa ese escenario: no recalcula nada |
| Banco (Fintoc) | `fixtures/fuentes-ejemplo.json` | **Ejemplo**: el modelo no trae banco; se marca "Datos de ejemplo" en pantalla |
| Identidad, socios, lo que pide | `fixtures/pyme.json` | **Inventado** (ver abajo), desde `demo/fixtures/pymes/panaderia-los-aromos/fa.json` y `kyc.json` |
| Entrevista: transcripción y trace | `fixtures/entrevista.json` | **Inventado** (ver abajo), escrito desde las dudas T1 y T10 del modelo y `respuestas-buenas.json` |
| Lista del banco | `fixtures/banco-pymes.json` | **Inventado**; `pyme_017` sale del modelo, el resto es ejemplo |

Las pantallas solo usan las funciones async de `datos.ts` (`leerPyme`, `leerCruce`, `leerPerfil`, `leerEntrevista`, `buscarPymes`, `leerFicha`) y sus tipos. Para conectar `juntarDatos` o el agente real, se cambia solo ese archivo.

### Formatos inventados (para que Danilo los revise)
- **`pyme.json`**: `{id_anonimo, razon_social, rut, rubro, region, periodo: {desde, hasta}, contacto: {correo, telefono}, representante: {nombre, rut, fuente, fecha}, socios: [{nombre, tipo: persona|empresa, porcentaje, fuente, alerta: id del informe del modelo | null}], pide: {monto, plazo_meses, para_que, fuente}}`.
- **`entrevista.json`**: `{audio: url | null, duracion_s, agente, pyme, turnos: [{t (s), quien: agente|pyme, texto, repregunta?, duda? (id del faltante)}], trace: [{t, tipo: tool|ok|ojo, nombre?, detalle}]}`. Si `audio` trae una URL, el reproductor usa ese audio; si es `null`, avanza con un reloj.
- **Estados de duda**: el modelo usa `abierta | explicada | contradicha | sin_respuesta | dato_aportado`; la interfaz muestra 3: `dato_aportado` → validada (azul), `explicada` → explicada por la pyme (rosado), el resto → abierta (borde punteado).
- **Fuentes**: `FA` = SII, `PK` = pasarela de pago (Payku por dentro; en pantalla se dice "pasarela de pago"), `BANCO` = banco vía Fintoc, `VENTAS` = sistema de ventas, `ERP` = ERP, `CR` = CMF vía Croma, `KYC` = representantes del SII, `DEC` = declarado por la pyme, `CALC` = calculado por el modelo; combinados con `+`. En los fixtures del modelo, "sistema de ventas" y "ERP" salen de la misma fuente `ERP` de Marco: ventas para el primero, márgenes y caja para el segundo.
- **Entrevista**: `entrevista.json` trae `{cuota}`, `{vigentes}`, `{cubre}` y `{cosas}`, que se llenan con el escenario elegido. Si con ese monto una duda no existe (por ejemplo T10 con $10 M a 36 meses), sus turnos se sacan y el resto se corre en el tiempo.

## Propuestas para elegir: `/mockups`
Página fuera de la navegación con 11 bloques (íconos, conectar una fuente, conectar todas, monto, cruce, puntaje por área, tarjeta de dato, estado de duda, entrevista, carga y pasos), cada uno con opciones de recursos y efectos distintos (trazo SVG, anillos, interruptor, deslizar, odómetro, radar, medidor, sello, karaoke, esqueleto…). Efectos en `src/pantallas/mockups.css`. Marcada con ★ la que está hoy en la app. Elegidas por Andrés y aplicadas: 1D (pulso al conectar y ícono negro cuando ya está), 2A, 3B (barra en segmentos), 4A con "Otro", 5A, 6A, 7B (odómetro en las tarjetas de datos), 8A, 9D (la frase que suena se escribe letra por letra), 10A, 11A. Los íconos son propios: los logos reales de Payku, Fintoc o el SII necesitan permiso de cada marca.

## Estilos para elegir: `/estilos`
La pantalla de Mi perfil en tres estilos, lado a lado: A · Glassmorphism, B · Neumorphism, C · Neobrutalismo. Cada uno vive bajo su clase en `src/pantallas/estilos.css` y no toca el resto de la app. Glass y neumorfismo suman transparencias, sombras y un gris de fondo que el sistema de diseño de Apta hoy no tiene: si se elige uno, hay que sumarlo a `docs/diseno` con Danilo.

**Desde el 06-12 la app va con el estilo plano de `docs/diseno`** (`config.tema = 'apta'`), por pedido de Danilo: sin vidrio, sin transparencias y sin el fondo con destellos de color. Andrés había elegido B (neumorphism) con los botones de A (glass). El relieve sigue en `src/tema-neu.css`, ya sin vidrio, y se vuelve a prender con `config.tema = 'neu'`.

## Preguntas abiertas → `src/config.ts`
Las 7 preguntas de `docs/financiamiento/flujo-de-inicio-a-fin.md` no las decide la interfaz. Lo que depende de ellas está en `config.ts`: entrevista solo con dudas (P1), ficha anónima hasta que la pyme acepta (P3), fuentes del guion (P6) y compartir con dudas abiertas (P7).

## Verificado (06-12)
- Con el servidor (`modules/entrevista`, modo grabado): portada → entrar → conectar → revisión con las 4 dudas del analista → «Hablar con el agente» sin voz cae a la grabada → las dudas cambian de estado → Mi perfil con la calificación final → compartir → el banco encuentra a `pyme_017` y abre su ficha. Otro monto crea otra sesión y la entrevista parte de cero. Sin errores en la consola. La voz en vivo se prueba en el despliegue, con la key de ElevenLabs.
- `npm run build` sin errores de TypeScript.
- Flujo completo en el navegador: portada → no representante no entra → representante entra → conecta 3 fuentes → revisión → entrevista (reproducir, saltar, repetir) → perfil → compartir → banco busca → ficha anónima → pedir avanzar → pyme acepta / no por ahora → ficha con nombre. Sin errores en la consola.
- En todas las pantallas: nada bajo 14 px, ningún botón bajo 44 px, como mucho un primario. Sin desborde en 360 px de ancho.
- No probado: con audio real de ElevenLabs (`entrevista.json` trae `audio: null`), en Safari y en el despliegue de Dokploy.

## Para revisar con el equipo
- Los datos de prueba de Marco **no cuentan la historia del guion**: ventas SII ~$8,8 M (no $7,9 M), Payku sobre el SII de marzo a junio (no $5,5 M con $2,4 M en efectivo), representante Carolina Muñoz Rojas 58% (no Carla Muñoz 55%), y la cuota no alcanza (DSCR 0,80). La interfaz muestra lo que sale del modelo; si manda el guion, se cambian los fixtures de Marco, no la interfaz.
- El banco (Fintoc) no está en el modelo: el cruce muestra SII, sistema de ventas y Payku.
