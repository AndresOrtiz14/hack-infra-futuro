# Apta · asistente financiero de voz

Agente de voz de ElevenLabs que conversa con la pyme y aclara solo lo que hace ruido en sus datos. Es para la demo de la Hack Infra Futuro 2026 (track Fintech). La pyme es Panadería Los Aromos SpA, de Carla Muñoz, y todo es ficticio.

El camino, como lo pidió Danilo el 06-12:

1. El modelo de riesgo junta los datos de las APIs y califica a la pyme.
2. El analista (`../analista/`) ve qué hace ruido y arma el guion: una duda por cosa que no calza, en orden de importancia.
3. El agente de voz hace esas preguntas, y nada más. Si todo calza, no hay entrevista.
4. Lo que falta queda marcado en la cuenta para subirlo; el código lo revisa y el modelo vuelve a calificar.

Con la panadería salen 4 dudas:

- **Capacidad de pago (T10, del modelo).** Según el banco le quedan 0,39 millones libres al mes y la cuota sería 0,79. Carla explica que venderá pan a dos casinos: queda **explicada**, con un respaldo opcional marcado.
- **Mes atípico (T5, del modelo).** Diciembre y septiembre venden mucho más. Carla dice Navidad y fiestas patrias: queda **explicada**; si sube la cartola de esos meses y calza con el SII, pasa a **validada**.
- **Socio con sanción (regla).** Inversiones Del Sur Ltda. tiene el 12% y una multa ficticia de la CMF. Como no es representante de la empresa en el SII, queda **validada**.
- **Falta la cotización (regla).** Queda **abierta** y marcada para subirla. Cuando la sube, se lee con Claude, el código revisa si calza y la duda pasa a **validada**.

Además:

- La entrevista solo aclara lo que no cuadra; no ofrece financistas (Danilo, 06-12). Con qué banco o financista tiene más chance va en la orientación pagada, con los 24 financistas de `datos/financistas.json` y sus requisitos públicos.
- Con todo eso se arma el **informe financiero**: las dos calificaciones, las ventas por fuente, las dudas, los documentos leídos, y lo que falta, cada cifra con su fuente. Los financistas no van en el informe: van solo en la orientación pagada (Danilo, 06-12).
- Hablar con el agente es gratis. Lo que se paga es la orientación sobre la documentación financiera (Danilo, 06-12). `POST /api/sesion/:id/orientacion` crea el cobro de Payku, uno por sesión. `GET /api/sesion/:id/orientacion` entrega `{pagado, precio, cobro, contenido}`, y el contenido sale solo si está pagado: `{segmento, financistas, aviso}`, con los tres financistas que más calzan y el aviso de que es una guía. Cada financista trae su `ficha` completa: requisitos (con `otros` y `sin_morosidad`), `documentos` como `[{nombre, como}]` (`como` dice quién lo emite, cómo conseguirlo, costo y vigencia, o es `null` si la guía no lo tiene), monto y plazo máximos, garantías, tiempo de aprobación, canal, fuentes `[{url, tipo}]`, `verificado` y `campos_no_verificados`. Un dato `null` es que no se encontró: no se inventa. Cuesta $10.000, y Apta cobra además el 1 % del crédito solo si se lo adjudican a la pyme (Danilo, 06-12). En la demo y en la prueba privada el cobro es simulado.

El agente nunca promete un crédito: la decisión de prestar la toma siempre una persona. Cada cifra que dice sale de una herramienta, y el estado de cada duda lo decide el código, no el modelo.

## Estado (06-12)

- **Agente creado** en la cuenta de ElevenLabs del equipo (plan Creator), con el visto bueno de Danilo. Su id está en `config/creado.json` y en `.env`. Es privado (`enable_auth`) y usa:
  - Claude Sonnet 5.5 con temperatura 0;
  - la voz *Catalina - Chilean Spanish*, con `eleven_v4_turbo`;
  - español, hora de Santiago y un máximo de 15 minutos por llamada.
- **Desplegado en Dokploy** (06-12, mañana) en https://apta.higestio.com, el dominio final (Danilo, 06-12), siempre con la panadería ficticia. Ver «Desplegado en Dokploy», más abajo.
- Las pruebas pasan (`npm run probar`; 9 son del camino de una empresa real) y los tipos compilan (`npm run tipos`).
- **Dudas desde el analista** (06-12, mañana): conectado en el servidor, la pantalla, el informe y el respaldo grabado. Con el visto bueno de Danilo, `actualizar` lo subió a ElevenLabs: el prompt nuevo, el saludo `{{apertura}}`, las dudas con id del analista (sin lista fija) y los datos post-llamada `dudas_estados` y `todo_calzaba` (revisado con la API).
- **Lo que falta subir, los documentos y el informe** andan (06-12, mañana). El agente en ElevenLabs ya tiene las 6 herramientas, con `pedir_documento`, y el prompt nuevo: lo subió `actualizar` con el visto bueno de Danilo.
- Primera entrevista real con voz el 06-12 a las 04:26, con la panadería. Las herramientas respondieron por el túnel, las dudas 01 y 02 quedaron validadas con las cifras correctas y la evaluación de ElevenLabs no encontró promesas ni cifras inventadas. Se cortó antes de la duda 03.
- Falta una entrevista completa para bajarla como respaldo (`npm run elevenlabs -- bajar <id>`).

## Levantarlo

Necesita Node 22.6 o más. Para leer documentos usa el SDK de Anthropic y zod: `npm install` en esta carpeta (en el Mac de Danilo ya están).

**Sin ElevenLabs (modo grabado).** No llama a ninguna API:

```bash
npm run grabado
```

Abre http://localhost:8790 y aprieta "Ver la entrevista grabada". La pantalla reproduce `respaldo/entrevista.json`: las frases, las herramientas, el trace, las dudas cambiando de estado y lo que queda marcado para subir. Al terminar se puede subir la cotización de ejemplo y abrir el informe, igual que después de una entrevista en vivo.

**Con ElevenLabs (entrevista real):**

1. El túnel, para que ElevenLabs llegue a las herramientas desde su nube. Deja esta ventana abierta:
   ```bash
   cloudflared tunnel --url http://localhost:8790
   ```
2. Copia la dirección `https://….trycloudflare.com` en `.env`, como `URL_PUBLICA`. Si cambió desde la última vez, sube la nueva a ElevenLabs:
   ```bash
   npm run elevenlabs -- actualizar
   ```
3. El servidor:
   ```bash
   npm run servidor
   ```
4. Abre http://localhost:8790 y aprieta "Pagar y hablar". El navegador va a pedir el micrófono.

El túnel rápido de cloudflared cambia de dirección cada vez que parte. Por eso, después de reiniciarlo hay que correr `actualizar`.

## Prueba privada con datos reales (solo en el Mac de Danilo)

```bash
npm run privado
```

Abre las sesiones con la empresa de prueba real de Fapro y HiGestio, en vez de la panadería. Lee Fapro y la API de HiGestio en modo real y solo lectura, con `FAPRO_RUT_PRUEBA` y `HIGESTIO_SUBDOMINIO_PRUEBA` de `../senales/.env`. Desde el 06-12 (usar todas las APIs que andan) usa también:

- **Croma** en real: busca sanciones de la CMF con el nombre de la empresa en el SII.
- **Payku** simulado, como en la demo (`MODO_PAYKU=grabado` en el script, pedido de Danilo del 06-12): la orientación no crea un cobro de verdad en Payku. El trace muestra `payku_crear_cobro` con `simulado: true` y ninguna dirección de des.payku.cl.
- **Fintoc** en modo de prueba, pero sin conectar el banco: sus movimientos de prueba son ficticios y se cruzarían con ventas reales.
- **El analista**, como la panadería. Claude va en `grabado` (`MODO_CLAUDE=grabado` en el script): nada de la empresa real va a Anthropic, el guion sale de la plantilla y los documentos subidos los revisa una persona.

Danilo lo autorizó el 06-12 con estas reglas:

- No se muestra en la demo, no se graba como respaldo y no se baja con `bajar`.
- El pedido de crédito y lo declarado son inventados (`src/caso-privado.ts`).
- La pantalla lo avisa con una banda rosada y esconde la entrevista grabada.
- Al terminar, vuelve a `npm run servidor`. Mientras el túnel está arriba, quien tenga la dirección puede ver esos datos.

Como es persona natural con giro, no tiene representante legal en el SII: el modelo de riesgo no lo califica (compuerta G1) y queda "Sin nota", en rojo. La pantalla, el informe y el agente lo dicen así, sin inventar un número. Si el analista falla, las dudas salen del cruce, como antes: la caída de las ventas en el SII, la deuda con la Tesorería sin convenio y el uso de la plata, numeradas 01 a 03.

## Empresas reales (desde el 06-12)

Danilo, el 06-12: en apta.higestio.com entran empresas reales y la panadería ficticia se apaga por ahora (`DEMO_PANADERIA=0` en Dokploy). Sin esa variable, la panadería sigue como siempre (las pruebas y `npm run grabado` la usan).

**El camino.**

1. **Entra.** `POST /api/sesion` con `{monto, plazoMeses, declarado}`. `declarado` trae lo que la pyme contó en el onboarding: `{nombre, rut, cargo, correo, empresaRut, empresaNombre, rubro, region, desde, ventasMes, medios[], registro, paraQue}`. El servidor valida el RUT (dígito verificador), el correo, el monto (de $100.000 a $2.000 millones) y el plazo (1 a 120 meses), y responde 201 con la sesión (`id`, `conexiones`). Si algo no sirve, responde 400 con `{error}` en simple. Sin `declarado` y con la panadería apagada, también responde 400.
2. **Conecta HiGestio.** `POST /api/sesion/:id/conexion/higestio` con `{subdominio, codigo}`. El dueño genera el código en HiGestio (Configuración → Mi negocio → Conectar con Apta, desde el 06-12) y HiGestio lo verifica en `POST /financiamiento/conexiones/verificar`. Un código malo da 403 y, a los 8 fallos, 429. Si el subdominio está en `HIGESTIO_CODIGOS` (lo de antes), el código se compara aquí. Solo si calza se leen las ventas, con la llave de financiamiento, que nunca sale del servidor. Responde `{ok, negocio, meses, ventasMes, desde, hasta}`; `ventasMes` es el promedio con IVA, menos lo devuelto.
3. **Conecta el SII con su Clave SII (Fapro), en nuestra pantalla** (Danilo, 06-12).
   - **Términos.** `GET /api/terminos/sii` entrega `{version, titulo, puntos[]}` (`src/terminos.ts`). El front los muestra tal cual y la empresa marca "Acepto". Si cambia el texto, cambia la versión.
   - **Conectar.** `POST /api/sesion/:id/conexion/fapro` con `{rut?, clave, acepta: true, versionTerminos}` (si no viene el RUT, usa el de la empresa). Sin `acepta: true` y la versión vigente responde 400 con `pideTerminos: true`, y la clave no sale del servidor. El trace anota qué versión aceptó y cuándo, nunca la clave.
   - **Cómo.** El servidor manda la clave a Fapro ("Vincular con Clave SII", `POST /api/v1.0/company/create_from_password`, con el token de Apta), que la valida contra el SII en el momento. Eso también prueba que la empresa es suya. Si ya estaba en la cartera, Fapro solo actualiza la clave. La clave no se guarda, no va al trace ni a los errores (se tacha si una API la repitiera).
   - **Respuestas.** Si Fapro ya tiene sus datos: 200 `{conectada: true, sincronizando: false, empresa, meses, ventasMes}` (boletas y facturas con IVA, promedio de los últimos 12 meses cerrados). Si recién la vinculó: 202 `{conectada: false, sincronizando: true, versionTerminos}`: la primera descarga del SII viene después, y el front consulta `GET /api/sesion/:id/conexion/fapro` cada algunos segundos hasta que diga `conectada: true`. La sesión lo muestra en `conexiones.faproSincronizando`.
   - **Sin clave.** Solo si ya conectó HiGestio y su negocio trae el mismo RUT (eso ya probó que es suya) y Fapro la tiene conectada. Si no, 400 con `pideClave: true`: saber un RUT no basta.
   - **Errores.** 403 si la clave no es correcta; 404 si el SII no reconoce el RUT; 429 después de 3 claves malas en 15 minutos con el mismo RUT (varios intentos fallidos pueden bloquear la clave en el SII); 502 si Fapro no responde; 503 si falta la cuenta de Fapro en el servidor.
4. **El informe y las dudas** salen solo de lo que conectó. Sin nada conectado, el informe responde 409.
5. **La carpeta para el financista** (solo con la orientación pagada): `GET /api/sesion/:id/carpeta?financista=ID` muestra en HTML lo que pide el financista: requisitos en frases y los documentos con cómo conseguir cada uno. Con `&descargar=1` baja **los datos mismos** en un zip (`<empresa>-<financista>.zip`, lo arma `paquete.ts`):
   - `informe.pdf`: resumen, ventas por mes según cada fuente, compras y ventas declaradas al SII, el detalle de HiGestio, la situación tributaria y la deuda con la Tesorería, los socios (sin RUT de personas), el banco, lo que revisamos y los documentos;
   - `datos.xlsx`: las mismas tablas, una hoja cada una, con números de verdad (se pueden sumar) y columnas que no caben en el PDF;
   - `documentos/`: los archivos que subió la empresa, tal cual. Si pasan de 25 MB en total no van, y el correo lo dice.

   Tiene formato de documento formal: un recuadro con el RUT, el título y el folio (`AAAAMMDD-XXXXXX`, el mismo para la misma sesión, financista y día), secciones numeradas, tablas con grilla, total y promedio, la fuente al pie de cada sección, y en cada página el número y un código de control. El Excel lleva el mismo encabezado y el mismo código en cada hoja: si calzan, traen los mismos datos. Es de Apta y lo dice; las notas del final aclaran que no es un certificado del SII ni de la Tesorería.

   Solo van datos reales: una empresa real usa sus fuentes en real y sin respaldo grabado (`modosReales`). Una tabla sin fuente no sale, ni vacía; las sanciones de los socios sin respuesta de Croma dicen "sin información", no 0. La tabla de fuentes lista lo consultado: Payku y el banco, apagados para una empresa real, no salen; el SII o HiGestio sin conectar dicen "No conectado por el contribuyente". Si alguna fuente vino de una respuesta grabada (la sesión de ejemplo), el documento dice en rojo «DATOS DE DEMOSTRACIÓN» en el encabezado, el pie y cada hoja. Las dudas T12 del modelo («fuente no conectada») no salen: hablan de la conexión, no de la empresa, y las dudas van en tercera persona.
6. **Mandarla.** `POST /api/sesion/:id/carpeta/enviar` con `{financista, correo}` la manda por Resend, con `informe.pdf` suelto y el zip adjuntos, para que el dueño la reenvíe tal cual a su ejecutivo. Si el correo no es el de la empresa, las respuestas van al de la empresa. Responde `{enviado: true, a, id}`. Si Resend falla responde 502: nunca se finge un envío. Hasta 5 envíos por sesión.

Errores de la conexión con HiGestio: 400 (falta o no sirve un dato), 403 (código que no calza, o el negocio no da permiso en HiGestio), 404 (no hay un negocio con ese subdominio), 409 (la sesión es la de ejemplo), 429 (8 códigos malos en 15 minutos con el mismo negocio), 502 (HiGestio no respondió) y 503 (falta configurar algo en el servidor). Los códigos se comparan en tiempo constante.

**Qué se usa con una empresa real.** Cada sesión real corre con sus propios modos (`conModos`, en `../senales/src/base.ts`), sin tocar los del servidor:

- Fapro y HiGestio, en real, solo si los conectó; si no, apagados.
- Croma, en real (las sanciones de la CMF con los nombres de los socios, como en la prueba privada).
- Payku y Fintoc, apagados: sus datos de prueba se mezclarían con los reales. La orientación pagada sí usa Payku, con el modo del servidor.
- Claude, como diga `MODO_CLAUDE`. Desde el 06-12, con `MODO_CLAUDE=real` (Dokploy), Claude escribe el guion del analista y lee los documentos subidos con los datos de la empresa real. Danilo: "los datos los tiene que tomar el modelo y lo tiene que tomar claude como ya habiamos acordado". Sin `MODO_CLAUDE=real`, el guion sale de la plantilla y los documentos los revisa una persona.
- Sin respaldo grabado: si una API falla, falla; no se rellena con datos de ejemplo. Y nada se graba con `GRABAR`.
- **La voz**, apagada: `/api/token` responde `{token: null, vozApagada: true, motivo}`, porque el agente de ElevenLabs piensa con Claude y las cifras de la empresa pasarían por ElevenLabs y por Anthropic. Se prende con `VOZ_CON_DATOS_REALES=1`, solo si Danilo lo decide.

`/salud` dice si la panadería está prendida (`demo`) y qué está configurado (`conexiones`: `higestio`, `fapro`, `correo`, `vozConDatosReales`), solo con sí o no, nunca los valores.

**Pruebas.** `pruebas/empresa-real.prueba.ts` (9 pruebas) simula HiGestio, Fapro y Resend con un `fetch` falso y datos inventados (Almacén La Esquina). No llama a nadie. Revisa, entre otras cosas, que la clave no salga sin términos aceptados y que no quede en la sesión, el trace ni el informe.

**Lo que dice Fapro** (docs.fapro.app, leído el 06-12): "Vincular con Clave SII" es para cuando la empresa entrega sus credenciales en tu propia pantalla; `/estado` responde 200 para cualquier RUT con `{conectada: true/false}`; la clave no se registra en logs, no se guarda en claro y va solo por HTTPS desde el servidor; si la empresa cambia su clave, la conexión se cae y hay que vincularla de nuevo; `POST /api/v1.0/company/disable` la deshabilita sin borrar lo bajado.

**Falta.** Cuánto demora la primera descarga del SII (Fapro no lo dice). Si Fapro entrega los documentos del SII en un ZIP. Y que un abogado revise los términos antes de usarlo con empresas que pagan: el SII trata la clave como personal.

## Las dudas salen del analista

`src/sesiones.ts` llama una vez por sesión a `analizar()` de `../analista/src/index.ts` (se importa tal cual; lo mantiene otra sesión). De ahí salen:

- **la primera calificación** (de 0 a 100, con semáforo) y un resumen;
- **`requiereEntrevista`**: si es `false`, la sesión viene con `sinEntrevista: true`, la pantalla lo dice y el agente, si igual lo llaman, se despide sin preguntar nada;
- **el guion**: el saludo (`{{apertura}}` en ElevenLabs) y cada duda con su id (`T10`, `R-COTIZACION`…), qué no calza, la pregunta, la repregunta si no responde claro, qué decir si calza y con qué documento se cierra.

El agente sigue ese guion. El estado lo decide el código, igual que antes: una duda del modelo queda **explicada** con la respuesta (nunca validada sin documento); las reglas (socio con sanción, ventas declaradas, cotización, Tesorería) usan sus mismas reglas de siempre.

Cada vez que cambia una duda, `cerrarEntrevista()` vuelve a calificar con cómo quedaron (`segunda_calificacion` en el trace). La pantalla muestra las dos notas ("63,8 → 65,5") y el informe las trae con el filtro y las áreas. La nota la calcula el modelo de riesgo y puede moverse si alguien lo cambia: las pruebas revisan la forma, no el número.

**La auditoría.** Antes de dar el informe por listo, el analista revisa 7 cuadres fuente contra fuente: sistema de ventas contra SII, tarjeta contra Payku, efectivo contra depósitos, Payku contra banco, lo declarado, los socios (suman 100 %) y quien entra (es representante). Lo que no cuadra pasa a ser duda (`R-CUADRE-VENTAS`, `-TARJETA`, `-EFECTIVO`, `-PAYKU` o `-SOCIOS`) y pide los meses que no cuadran. Se conversa como las del modelo (con la explicación queda *explicada*) y se cierra con un documento:

- ventas: la cartola o el libro de ventas de esos meses, a ±15 % de lo que dice el SII;
- tarjeta, efectivo o abonos de Payku: queda subido y lo revisa una persona (ver cuál fuente tiene razón no es una regla simple);
- socios: la escritura, con el porcentaje de cada socio, sumando 100 %.

Al cerrar la entrevista se audita de nuevo. El informe dice "Listo para compartir" solo si todo cuadra o quedó aclarado, no quedan dudas abiertas y no falta nada obligatorio por subir; si no, dice "Todavía no está listo" con los motivos. La pantalla lo muestra junto al enlace del informe, y el informe trae la tabla "Lo que revisamos". Los RUT que vengan en el detalle de un control se ocultan.

Con la panadería, los 7 cuadran: el informe queda listo cuando se sube la cotización.

Si el analista falla, queda `error:analista` en el trace y la entrevista sigue con las dudas del cruce.

## Lo que falta subir, los documentos y el informe

**Marcar en la cuenta.** Cuando `validar_dato` o `marcar_duda` dejan una duda abierta o explicada, el código anota en la cuenta de la pyme el documento que la cerraría. Si la duda quedó abierta es obligatorio; si quedó explicada, es un respaldo opcional. No se repite, y el texto de la herramienta trae la frase para que el agente lo diga ("Te lo dejé marcado en tu cuenta…").

Qué documento pide cada duda lo dice el analista (`cierraCon`); `src/pendientes.ts` solo le pone nombre. Si el analista dice que se cierra con la explicación, no se marca nada.

| Duda | Documento que la cierra |
|---|---|
| Falta la cotización (uso de la plata) | La cotización de lo que va a comprar |
| Deuda con la Tesorería | El convenio de pago (o un certificado sin deuda fuera de convenio) |
| Ventas | La cartola del banco o el libro de ventas de los últimos 3 meses |
| Mes atípico (T5) | La cartola o el libro de ventas de esos meses |
| Capacidad de pago (T10) | Un respaldo de cómo va a pagar la cuota (pedidos o contratos nuevos) |
| Socio con sanción | La escritura o los estatutos de la sociedad |

Si la pyme menciona otro documento que la respalda (un contrato con un cliente grande, por ejemplo), el agente lo marca con `pedir_documento`.

**Subir y leer.** En la pantalla, cada cosa marcada tiene "Subir PDF o foto" (hasta 10 MB). Claude (Opus 5.5, con *structured outputs*) saca los datos del documento en un formato fijo para cada tipo (`src/analisis.ts`). Claude solo lee: si el documento calza y si cierra la duda lo deciden las reglas de `src/documentos.ts`:

- tiene que ser lo que se pidió y, si dice a nombre de quién, a nombre de la empresa;
- la cotización no puede tener más de 120 días ni sumar menos de la mitad de lo que pide;
- la cartola o el libro de ventas tiene que promediar, en los últimos 3 meses, hasta un 15% más o menos que lo declarado;
- para un mes atípico, la cartola tiene que traer esos meses y cada uno tiene que estar hasta un 15% más o menos de lo que dice el SII;
- la escritura tiene que mostrar que el socio con sanción no administra la empresa;
- si no se pudo leer, queda subido y "lo revisa una persona": la duda no cambia.

| `MODO_CLAUDE` | Qué hace |
|---|---|
| `grabado` (el de siempre con `USE_MOCKS=1`) | Solo lee los documentos de la demo, con lo guardado en `datos/analisis-grabado/<sha256>.json`. Cualquier otro queda para una persona. No llama a nadie. |
| `real` | Manda el documento a la API de Anthropic. Necesita `ant auth login` (o `ANTHROPIC_API_KEY`). El modelo se cambia con `ANALISIS_MODELO`. |

**La cotización de ejemplo.** `public/demo/cotizacion-horno-ficticia.pdf`: Hornos del Sur Ltda. (ficticia), un horno rotativo por $14.875.000 con IVA, a nombre de la panadería. La pantalla tiene el botón "Usar la cotización de ejemplo" (no aparece en la prueba privada). `npm run cotizacion-demo` la rehace junto con su lectura grabada.

**El informe financiero.** `GET /api/sesion/<id>/informe` lo entrega en JSON (`antesala-informe/1`) y http://localhost:8790/informe?sesion=<id> lo muestra, listo para imprimir o guardar en PDF. Dice si está listo para compartir (o por qué todavía no) y trae lo que revisamos entre las fuentes, la calificación antes y después de la entrevista (con el filtro del modelo y el puntaje por área), el pedido, la empresa, las ventas mes a mes por fuente, las obligaciones con el Estado, los socios, las dudas con su respaldo y de dónde salieron (modelo o regla), los documentos con lo leído y la revisión, lo que falta subir y de dónde sale cada dato. No trae financistas: van solo en la orientación pagada. Ningún texto lo escribe un modelo: las frases salen de las mismas reglas que deciden las dudas.

**El respaldo grabado.** Al reproducir la entrevista grabada, la pantalla abre por detrás una sesión que corre las mismas herramientas (`POST /api/sesion/grabada`). Así, al terminar, se puede subir la cotización y ver el informe aunque ElevenLabs no ande. En la prueba privada esa ruta responde 403.

## Llaves y variables

Ninguna llave va en el código. `npm run servidor` y `npm run elevenlabs` leen primero `../senales/.env` y después `.env` de esta carpeta. Si una variable está en los dos, gana `.env`.

| Variable | Dónde | Qué es |
|---|---|---|
| `ELEVENLABS_API_KEY` | `../senales/.env` | La key de la cuenta del equipo. Ya está puesta. |
| `ELEVENLABS_AGENT_ID` | `.env` | La escribe `crear`. |
| `ELEVENLABS_VOICE_ID` | `.env` | La voz. Para buscar otra: `npm run elevenlabs -- voces chilean`. |
| `ELEVENLABS_LLM` | `.env` | `claude-sonnet-5-5`. |
| `URL_PUBLICA` | `.env` | La dirección https a la que llama ElevenLabs: https://apta.higestio.com (Dokploy) o la del túnel, si pruebas en el Mac. |
| `TOOL_SECRET` | `.env` | Lo que ElevenLabs manda en el header `x-tool-secret`. En ElevenLabs vive como secreto del workspace (`antesala_tool_secret`). |
| `USE_MOCKS`, `MODO_<FUENTE>` | `.env` | Fapro, Payku, Fintoc, Croma y HiGestio van grabados; ElevenLabs va real. |
| `PRECIO_ORIENTACION_CLP` | `.env` | Lo que paga la pyme por la orientación sobre su documentación. Por defecto, 10000 (Danilo, 06-12); el 1 % de éxito se cobra aparte, solo si adjudican el crédito. `PRECIO_DUDAS_CLP`, el nombre viejo, también sirve. |
| `MODO_CLAUDE` | `.env` | `grabado` o `real`, para leer los documentos (ver arriba). |
| `ANTHROPIC_API_KEY` | `.env` | Solo con `MODO_CLAUDE=real`, si no usas `ant auth login`. |
| `DEMO_PANADERIA` | Dokploy | `0` apaga la panadería ficticia: solo entran empresas reales. |
| `HIGESTIO_CODIGOS` | Dokploy | El código de conexión de cada negocio: `subdominio:codigo,…`. |
| `HIGESTIO_FINANCIAMIENTO_LLAVE` | Dokploy | La llave para leer las ventas de HiGestio (la del módulo financiamiento). `HIGESTIO_API_URL` cambia la dirección (por defecto, https://api.higestio.com/api). |
| `FAPRO_EMAIL`, `FAPRO_PASSWORD` | Dokploy | La cuenta de Apta en Fapro: con ella se vinculan las empresas que dan su Clave SII y se leen sus datos. |
| `FAPRO_SIMULADO_BASE_URL` | Dokploy | Solo los negocios de prueba van al Fapro simulado; las empresas reales siguen en el Fapro de verdad (Danilo, 06-12). Ej.: `<url de la entrevista>/fapro-simulado`, con `FAPRO_SIMULADO=1`. |
| `RESEND_API_KEY`, `CORREO_REMITENTE` | Dokploy | Para mandar la carpeta. El remitente tiene que ser de un dominio verificado en Resend. |
| `VALOR_UF` | Dokploy | La UF en pesos, para pasar el monto y las ventas a UF (tamaño de la empresa y montos de los financistas). Para una empresa real, por defecto 41.481 (06-12-2026); la panadería sigue con 39.500. |
| `VOZ_CON_DATOS_REALES` | Dokploy | `1` deja hablar por voz a una empresa real. Apagado mientras Danilo no lo decida. |

Los ejemplos de todas las variables están en `.env.example`.

## Crear o cambiar el agente

Crear o cambiar el agente es una acción hacia afuera: pídele el visto bueno a Danilo antes.

```bash
npm run elevenlabs                       # el plan: qué se crearía y qué variable falta (no llama a nadie)
npm run elevenlabs -- voces chilean      # voces con acento chileno (solo lee)
npm run elevenlabs -- crear              # voz a "My Voices", secreto, 6 herramientas y agente; guarda los ids
npm run elevenlabs -- actualizar         # sube de nuevo el prompt, las herramientas (y crea las nuevas), la voz y la URL del túnel
npm run elevenlabs -- tests              # crea los 5 tests de simulación en ElevenLabs y los corre
npm run elevenlabs -- resultado <id>     # resultado de esa corrida
npm run elevenlabs -- bajar <conv_id>    # guarda una conversación real (texto y audio) en respaldo/real/
```

- **Configuración del agente.** Está en `src/config-elevenlabs.ts`, y `npm run config` la deja legible en `config/`.
- **Prompt.** Es `prompt.md`. Si lo cambias, corre `npm run config` y después `actualizar`.
- **Voces de la biblioteca.** El agente solo puede usarlas si están en "My Voices", así que `crear` y `actualizar` las agregan solas.
- **Probar desde el dashboard.** El botón *Test AI agent* usa la sesión `demo`. Para ver en vivo sus dudas y su trace, abre http://localhost:8790/prueba?sesion=demo.

## Herramientas (webhooks `POST /tools/:nombre`)

Todas responden 200 con el contrato del equipo, `{ok, data, error, source, ms}`, más un `texto` corto para que el agente lo diga. Cada llamada queda en el trace de la sesión, con eventos `{t, kind, name, detail}`.

| Herramienta | Para qué |
|---|---|
| `cruzar_fuentes` | Muestra el pedido, los promedios de 12 meses (declarado, SII, Payku, banco y ERP), el resumen del analista y el guion de cada duda, en orden. Si todo calza, le dice al agente que se despida. |
| `fapro_ventas_y_boletas` | Separa las boletas y facturas del SII mes a mes, para explicar las ventas que no pasan por Payku. |
| `validar_dato` | Revisa lo que dice la pyme contra una fuente. El estado lo decide el código; una duda del modelo queda explicada con la respuesta. Si no queda validada, marca en la cuenta lo que la cerraría. |
| `marcar_duda` | Deja una duda explicada o abierta cuando no hay documento, y marca en la cuenta lo que la cerraría. No toca una duda que ya está validada. |
| `pedir_documento` | Marca en la cuenta un documento que la pyme mencionó y no estaba marcado. |

## Archivos

- `prompt.md`: el prompt de voz (español de Chile, tuteo, frases cortas).
- `src/`:
  - `servidor.ts`: `/api/sesion`, `/api/token` (gratis), la orientación pagada (`/api/sesion/:id/orientacion`), las conexiones y la carpeta de una empresa real, `/api/grabacion`, la subida de documentos, el informe, `/tools/*` y `/salud`;
  - `herramientas.ts`, `dudas.ts` (las del analista y las del cruce), `financistas.ts`, `sesiones.ts` (llama al analista y recalifica), `caso-demo.ts`, `caso-privado.ts` y `texto.ts`;
  - `pendientes.ts` (qué documento cierra cada duda), `analisis.ts` (la lectura con Claude), `documentos.ts` (las reglas) e `informe.ts`;
  - `caso-real.ts` (la empresa real que entra por el onboarding y sus modos), `conexiones.ts` (HiGestio, y el SII con su Clave SII vía Fapro), `terminos.ts` (lo que acepta antes de dar la clave) `paquete.ts` (el PDF, el Excel y el zip con los datos de la empresa) y `carpeta.ts` (la vista HTML para el financista y el envío por Resend).
- `public/index.html`: la pantalla, con pagar y hablar, la conversación, las dudas, lo que falta subir y el trace. Usa `@elevenlabs/client` desde jsDelivr.
- `public/informe.html`: el informe financiero. `public/demo/`: la cotización ficticia.
- `pruebas/agente.prueba.ts`: las pruebas de las herramientas, el servidor y la simulación de la entrevista contra el servidor. También revisa que la config y el respaldo estén al día. `pruebas/empresa-real.prueba.ts`: el camino de una empresa real.
- `respaldo/`: la entrevista grabada (`entrevista.json` y `guion.md`). Se rehace con `npm run respaldo`.
- `config/`: lo que se manda a ElevenLabs. `creado.json` guarda los ids.
- `datos/analisis-grabado/`: lo leído de los documentos de la demo, por sha256.
- `scripts/armar-cotizacion-demo.ts`: arma la cotización ficticia y su lectura grabada.
- `datos/financistas.json` y `datos/fuentes_documentos.json`: las copias de `demo/fixtures/requisitos-credito/` del repo del equipo (los financistas y cómo conseguir cada documento). Se actualizan con `npm run financistas`.

## Decisiones de Danilo (06-12)

- **LLM:** Claude Sonnet 5.5.
- **Financistas:** los reales, solo en la orientación pagada y con aviso ("es una guía; cada institución decide; la lista no depende de quién le paga a Apta").
- **Socio con sanción:** termina *validada*, porque la socia no es representante. El tablero de diseño decía *explicada*: hay que alinear el tablero o el pitch.
- **Dudas personalizadas:** salen del análisis de cada pyme, ya no las 3 fijas. Si todo calza, no se pregunta ni se pide nada.
- **Precio:** $10.000 por defecto, más 1 % del crédito solo si se lo adjudican (Danilo, 06-12).

## Ojo

- Mientras el túnel está arriba, quien tenga su dirección puede abrir una sesión. Como hablar es gratis, podría gastar minutos de voz (hasta 15 por llamada). Apaga el túnel cuando no lo uses.
- **Datos reales:** la empresa de la prueba privada es real, así que no se usa en la demo. Antes de mostrar una conversación bajada con `bajar`, revisa que no tenga datos reales.
- **Documentos reales:** con `MODO_CLAUDE=real`, lo que se sube va a la API de Anthropic. En la prueba privada, no subas documentos de la empresa real sin que Danilo lo diga.
- **El informe de la prueba privada** trae datos reales: no se comparte ni se muestra.
- **Adaptadores y analista:** se usan desde `../senales/src/index.ts` y `../analista/src/index.ts`. El 06-12 se les agregó lo mínimo para las empresas reales: los modos por sesión (`conModos`, el modo `apagado` y `sinRespaldo` en `base.ts`), Payku apagado en `payku.ts` y la plantilla del analista cuando Claude está apagado (`redactar.ts`).
- **Empresas reales en público:** antes de prender `DEMO_PANADERIA=0` en Dokploy, Danilo tiene que confirmar que se muestren datos reales en apta.higestio.com (hasta el 06-12 la regla era «todo ficticio»).
- **IVA en el mes atípico:** el texto del analista dice "en diciembre de 2025 vendiste 8,57 millones" (sin IVA), y la tabla del informe muestra 10,2 en el SII (con IVA). Falta que el analista diga "sin IVA": se lo pedí a la sesión que lo mantiene.

## Desplegado en Dokploy

- **Dónde.** App `entrevista` del proyecto `hackaton` en el Dokploy de Danilo: https://apta.higestio.com, el dominio final (`/salud` dice si está viva). Pasa por Cloudflare, con el comodín de higestio.com («apta» está libre en HiGestio: ningún negocio lo usa). También responde en https://antesala.higestio.com, el primero, y en https://antesala.64.176.27.203.sslip.io, pero la red del evento bloquea sslip.io.
- **Cómo se construye.** Con el `Dockerfile` de esta carpeta (en Dokploy: Docker File `modules/entrevista/Dockerfile`, contexto `.`). Trae `senales`, `analista` y `riesgo`, y construye el front (`modules/web`), que el servidor sirve en `/`; la pantalla de prueba queda en `/prueba`. «Create Environment File» está apagado, para que ninguna llave quede dentro de la imagen.
- **Cómo se sube un cambio.** La cuenta de GitHub de Dokploy no ve este repo, así que se sube un zip (proveedor Drop). Primero haz commit, después corre `npm run dokploy:zip` y, en Dokploy, ve a entrevista → General → Drop, sube el zip y aprieta Deploy. El zip lleva solo lo que está en el último commit.
- **Variables.** `ELEVENLABS_AGENT_ID` y `URL_PUBLICA` no son secretas. `ELEVENLABS_API_KEY` y `TOOL_SECRET` las pega Danilo en Dokploy y nunca van en el código. Si cambia una variable, hay que volver a apretar Deploy.
- **ElevenLabs.** Para que el agente llame al despliegue: `URL_PUBLICA=https://apta.higestio.com npm run elevenlabs -- actualizar`, con la key en `.env`. Es una acción hacia afuera: pide el visto bueno de Danilo antes.
- **Qué corre.** Hasta el 06-12, siempre la panadería, con `USE_MOCKS=1` y `MODO_CLAUDE=grabado`; la voz, en vivo (`MODO_ELEVENLABS=real`). Payku sigue simulado. `DESPLIEGUE=dokploy` apaga la prueba privada aunque alguien ponga `CASO=privado`. Para empresas reales (ver «Empresas reales»), Danilo pone en Dokploy `DEMO_PANADERIA=0` y las variables de HiGestio, Fapro y Resend; el código no cambia. Por esa dirección pasan Claves SII: tiene que ser siempre https (Cloudflare) y nadie debe registrar los cuerpos de las peticiones.
- **Si cambia el modelo de riesgo.** Corre `npm run respaldo` y `npm run probar`, haz commit y sube un zip nuevo.

## En el repo del equipo

Desde el 06-12 vive en `modules/entrevista`, junto a `modules/senales` (los adaptadores) y `modules/analista`, que importa por su `src/index.ts`. El modelo de riesgo es `modules/riesgo`, del mismo repo. Cómo corre en Dokploy: «Desplegado en Dokploy», arriba.
