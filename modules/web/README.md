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
Desplegado, el servidor de `modules/entrevista` sirve este front ya construido en https://antesala.higestio.com (ver su README, «Desplegado en Dokploy»).
`npm run fixtures` corre el modelo de Marco (`modules/riesgo`, Python 3, solo su punto de entrada) con los datos de prueba de la panadería y deja su salida en `src/fixtures/modelo/`. **No se sube al repo** (el `.gitignore` de la raíz protege las pruebas ciegas de riesgo). Para desplegar, la imagen de build necesita Python 3, o hay que decidir con Marco si estos JSON se pueden subir.

## Pantallas → botones → destino
6 pantallas. Un botón primario por pantalla. Arriba: logo (→ `/`), "Pyme / Banco" ("Pyme" lleva al paso en que va la pyme) y "Reiniciar demo".

**La pyme no ve el trace del agente** (pedido de Andrés el 06-12: no quiere ver datos técnicos). El componente `Trace` sigue en `componentes/piezas.tsx` por si el equipo lo quiere en otro lado; el trace del fixture se usa por dentro para cambiar el estado de cada duda mientras suena la entrevista.

**Animaciones**: entrada escalonada de cada tarjeta, cifras que cuentan, barras que crecen, chips que saltan al cambiar de estado, el ✓ del logo que se dibuja, la onda del audio y un resguardo (`Resguardo.tsx`) para que un error nunca deje la pantalla en blanco. Con "reducir movimiento" activado en el sistema, no se anima nada.

Los pasos de arriba (Conectar, Revisión, Mi perfil) se pueden tocar para ir y volver.

| Pantalla | Botón primario → destino | Otros |
|---|---|---|
| Portada `/` | Soy una pyme → `/pyme` | Soy un banco → `/banco` |
| 1. Conectar `/pyme` | Entrar con ClaveÚnica (simulada) → en la misma pantalla: Revisar mis datos → `/pyme/revision` | Probar con alguien que no es representante (no entra) · Conectar (cada fuente) · Conectar todas · elegir monto ($5 a $25 M, u "Otro" para escribir de $1 a $30 M) y plazo (12, 24 o 36 meses) |
| 2. Revisión `/pyme/revision` | Hablar con el agente (voz en vivo con ElevenLabs; si no hay voz, pasa la entrevista grabada) · Ver la entrevista grabada → al terminar: Ver mi perfil → `/pyme/perfil` | Lo que encontramos en cada fuente · Saltar al final · ← 1. Conectar · 3. Mi perfil → |
| 3. Mi perfil `/pyme/perfil` | Compartir con bancos (consentimiento por fuente en la misma pantalla). Si un banco pidió avanzar: Aceptar | No por ahora · Ver como banco |
| Banco `/banco` | Buscar | Abrir ficha → `/banco/pyme_017` |
| Ficha `/banco/:id` | Pedir avanzar | Seguir cada semana · Volver |

El estado de la demo (qué conectó, si compartió, si el banco pidió avanzar, si aceptó) vive en `localStorage` (`src/estado.tsx`): se puede abrir la pyme y el banco en dos ventanas y cada lado ve lo del otro al instante.

## De dónde salen los datos (`src/datos.ts`, el único archivo que lee datos)
Desde el 06-12, `src/datos.ts` lee del servidor de `modules/entrevista`: crea la sesión con el monto y el plazo elegidos (`POST /api/sesion`), y de ahí salen las fuentes, las dudas, la calificación, el informe y la ficha del banco. La voz en vivo pide el token a `/api/token` y, mientras conversan, el estado de cada duda lo marca el servidor. Si el servidor no responde, cae a `src/datos-fixtures.ts`, los datos de prueba de abajo.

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
- **Fuentes**: `FA` = SII, `PK` = pasarela de pago (Payku por dentro; en pantalla se dice "pasarela de pago"), `BANCO` = banco vía Fintoc, `VENTAS` = sistema de ventas, `ERP` = ERP, `CR` = CMF vía Croma, `KYC` = ClaveÚnica, `DEC` = declarado por la pyme, `CALC` = calculado por el modelo; combinados con `+`. En los fixtures del modelo, "sistema de ventas" y "ERP" salen de la misma fuente `ERP` de Marco: ventas para el primero, márgenes y caja para el segundo.
- **Entrevista**: `entrevista.json` trae `{cuota}`, `{vigentes}`, `{cubre}` y `{cosas}`, que se llenan con el escenario elegido. Si con ese monto una duda no existe (por ejemplo T10 con $10 M a 36 meses), sus turnos se sacan y el resto se corre en el tiempo.

## Propuestas para elegir: `/mockups`
Página fuera de la navegación con 11 bloques (íconos, conectar una fuente, conectar todas, monto, cruce, puntaje por área, tarjeta de dato, estado de duda, entrevista, carga y pasos), cada uno con opciones de recursos y efectos distintos (trazo SVG, anillos, interruptor, deslizar, odómetro, radar, medidor, sello, karaoke, esqueleto…). Efectos en `src/pantallas/mockups.css`. Marcada con ★ la que está hoy en la app. Elegidas por Andrés y aplicadas: 1D (pulso al conectar y ícono negro cuando ya está), 2A, 3B (barra en segmentos), 4A con "Otro", 5A, 6A, 7B (odómetro en las tarjetas de datos), 8A, 9D (la frase que suena se escribe letra por letra), 10A, 11A. Los íconos son propios: los logos reales de Payku, Fintoc o el SII necesitan permiso de cada marca.

## Estilos para elegir: `/estilos`
La pantalla de Mi perfil en tres estilos, lado a lado: A · Glassmorphism, B · Neumorphism, C · Neobrutalismo. Cada uno vive bajo su clase en `src/pantallas/estilos.css` y no toca el resto de la app. Glass y neumorfismo suman transparencias, sombras y un gris de fondo que el sistema de diseño de Apta hoy no tiene: si se elige uno, hay que sumarlo a `docs/diseno` con Danilo.

**Elegido por Andrés: B (neumorphism) con los botones de A (glass).** Está en `src/tema-neu.css`, una capa encima de `apta.css` y `piezas.css` que solo actúa con `<html data-tema="neu">`. Se prende y se apaga con `config.tema` en `src/config.ts` (`'neu'` o `'apta'`).
Detrás de todo va el fondo con destellos de color del estilo A (pedido por Danilo), que se apaga con `config.fondoDestellos`.

## Preguntas abiertas → `src/config.ts`
Las 7 preguntas de `docs/financiamiento/flujo-de-inicio-a-fin.md` no las decide la interfaz. Lo que depende de ellas está en `config.ts`: entrevista solo con dudas (P1), mostrar que el agente es pagado (P2), ficha anónima hasta que la pyme acepta (P3), fuentes del guion (P6) y compartir con dudas abiertas (P7).

## Verificado (06-12)
- Con el servidor (`modules/entrevista`, modo grabado): portada → entrar → conectar → revisión con las 4 dudas del analista → «Hablar con el agente» sin voz cae a la grabada → las dudas cambian de estado → Mi perfil con la calificación final → compartir → el banco encuentra a `pyme_017` y abre su ficha. Otro monto crea otra sesión y la entrevista parte de cero. Sin errores en la consola. La voz en vivo se prueba en el despliegue, con la key de ElevenLabs.
- `npm run build` sin errores de TypeScript.
- Flujo completo en el navegador: portada → no representante no entra → representante entra → conecta 3 fuentes → revisión → entrevista (reproducir, saltar, repetir) → perfil → compartir → banco busca → ficha anónima → pedir avanzar → pyme acepta / no por ahora → ficha con nombre. Sin errores en la consola.
- En todas las pantallas: nada bajo 14 px, ningún botón bajo 44 px, como mucho un primario. Sin desborde en 360 px de ancho.
- No probado: con audio real de ElevenLabs (`entrevista.json` trae `audio: null`), en Safari y en el despliegue de Dokploy.

## Para revisar con el equipo
- Los datos de prueba de Marco **no cuentan la historia del guion**: ventas SII ~$8,8 M (no $7,9 M), Payku sobre el SII de marzo a junio (no $5,5 M con $2,4 M en efectivo), representante Carolina Muñoz Rojas 58% (no Carla Muñoz 55%), y la cuota no alcanza (DSCR 0,80). La interfaz muestra lo que sale del modelo; si manda el guion, se cambian los fixtures de Marco, no la interfaz.
- El banco (Fintoc) no está en el modelo: el cruce muestra SII, sistema de ventas y Payku.
