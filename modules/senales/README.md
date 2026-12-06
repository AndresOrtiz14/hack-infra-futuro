# Adaptadores de las APIs (Hack Infra Futuro · Antesala)

Las conexiones de la demo con Fapro (SII), Payku, Fintoc, Croma, ElevenLabs y HiGestio. Cada una trae su respaldo grabado. Quedaron armadas el domingo 6-12 hacia las 03:30 y probadas sin red. Desde las 05:30, además, arman el expediente del modelo de riesgo de Marco y lo corren (ver "El modelo de riesgo de Marco").

**Dónde viven.** En `modules/senales` del repo del equipo desde el 06-12. No van en `modules/web`: guardan secretos y tienen que correr en el servidor. Los usan `modules/analista` y `modules/entrevista`.

## Cómo se usa

Necesita Node 22.6 o más nuevo y, para el modelo de riesgo, Python 3.9 o más: el modelo es `modules/riesgo` de este mismo repo (o el que diga `RIESGO_REPO`). No hay que instalar nada.

```bash
npm run grabados      # arma las respuestas grabadas de la Panadería Los Aromos (todo ficticio)
npm run probar        # 32 pruebas sin red: modo grabado completo, modo real con la red simulada y el modelo de riesgo
npm run conexiones    # prueba cada API de verdad con las claves del .env y dice cuál anda
npm run evaluar       # la panadería por el modelo de Marco: calificación, disparadores y dudas para el agente
```

Uso desde el código:

```ts
import { juntarDatos, fapro, payku, fintoc, croma, elevenlabs } from './src/index.ts';

const d = await juntarDatos('76.543.210-K', { quienEntra: '11.111.111-1', declaradoMes: 8_000_000, valorUf: 39_500 });
d.perfil      // lo que recibe riesgo.evaluarPyme: sin RUT ni nombres
d.identidades // quién es cada acc_N; se queda de nuestro lado
d.cruce       // la duda 01: declarado, SII, Payku y efectivo en el banco, mes a mes
d.hechos      // campos del checklist de requisitos (demo/fixtures/requisitos-credito)
d.traza       // eventos para el panel del agente trabajando
```

Cada función devuelve el formato de `shared/CONTRATOS.md`: `{ ok, data, error, source, ms }`. Además, cuando se usó lo grabado porque la API falló, devuelve `respaldo` con el motivo.

## Modos

| Variable | Qué hace |
|---|---|
| `USE_MOCKS=1` | Todo sale de `grabados/` (D-004). No llama a nadie. |
| `USE_MOCKS=0` | Intenta la API de verdad. Si falla o faltan claves, usa lo grabado y lo anota en `respaldo`. |
| `MODO_FAPRO=real` (o `MODO_PAYKU`, `MODO_FINTOC`, `MODO_CROMA`, `MODO_ELEVENLABS`, `MODO_HIGESTIO`) | Manda sobre `USE_MOCKS` para esa fuente. Sirve para la demo: todo grabado y una sola fuente en vivo. |
| `GRABAR=1` | Guarda en `grabados/` lo que responde la API real. Úsalo solo con empresas de prueba. |
| `GRABADOS_DIR` | Otra carpeta de grabados. En el repo del equipo sería `demo/fixtures`. |

**Con plata no hay respaldo.** Si `payku.crearCobro` falla de verdad, devuelve `ok: false`: nunca se finge un pago. En modo grabado devuelve un cobro marcado `simulado: true`.

## Qué hay en cada archivo

| Archivo | Para qué |
|---|---|
| `src/base.ts` | El resultado y el trace del contrato, los modos, la llamada con respaldo, RUT y meses |
| `src/http.ts` | fetch con tiempo máximo y un reintento si la API pide esperar (429). Los errores no muestran la query ni los headers |
| `src/fapro.ts` | `probarCuenta`, `vincularConClave` (enrola una empresa con su Clave SII; sin grabado ni respaldo), `estado`, `socios`, `representantes`, `carpetaTributaria` (unos 20 s), `ventasPorMes`, `boletasMes`, `deudaTgr`, `categoria`. Convierte a `accionistas`, ventas del SII y el resumen de la carpeta |
| `src/payku.ts` | `historialCobros` (siempre grabado), `listarCobros` (sandbox real), `crearCobro`, `estadoCobro` y `senalesDeCobros` (el `cobros` del contrato) |
| `src/fintoc.ts` | `crearIntentoDeConexion`, `canjearToken` y `movimientos`. `resumenBanco` calcula entradas, salidas, efectivo y abonos de Payku por mes |
| `src/croma.ts` | `buscarSanciones` y `sancionesDe` (solo cuenta la que nombra exactamente a la persona o empresa) |
| `src/elevenlabs.ts` | `tokenDeConversacion` para que el navegador hable con el agente privado |
| `src/higestio.ts` | `ventasDelNegocio` (las ventas por mes del sistema de ventas, con permiso del dueño), `cruzarConSii` y `efectivoPorMes` |
| `src/juntar.ts` | `juntarDatos`: llama a todo, cruza y arma perfil, cruce, checklist y trace. Con `subdominioHigestio`, suma lo que dice HiGestio al cruce |
| `src/expediente.ts` | `armarExpediente`: el expediente que pide `modules/riesgo`, con las 6 fuentes (DEC, KYC, ERP, PK, FA, CR) como las entrega cada API |
| `src/riesgo.ts` | `evaluar`, `aplicarRespuestas`, `dudasParaElAgente` y `respuestaDesdeEstado`. Llama al modelo por `riesgo/puente.py` |
| `riesgo/puente.py` | Recibe un JSON, corre `evaluar_pyme` o `aplicar_respuestas` del repo del equipo y devuelve otro. No toca la carpeta de Marco |
| `scripts/evaluar.ts` | La panadería por el modelo, de punta a punta. Deja `salidas/panaderia-los-aromos.json` |
| `scripts/generar-grabados.ts` | Arma los grabados de la demo con semilla fija: siempre da lo mismo |
| `scripts/probar-conexiones.ts` | Prueba las APIs reales sin mostrar datos ni claves |
| `pruebas/adaptadores.prueba.ts` | Las 33 pruebas |

## Dónde sacar cada clave

Ninguna clave va en el código ni en el chat. Van en un `.env` (copia de `.env.example`) que no se sube. Después de llenarlo, `npm run conexiones` dice cuál anda.

| API | Qué hay que conseguir | Dónde | Variables | Para qué en la demo |
|---|---|---|---|---|
| **Fapro** (SII) | El email y la clave de una cuenta de la plataforma Fapro. No hay API key. Pide también **una empresa de prueba** (su RUT). | El dueño de Fapro, esta noche. Documentación en docs.fapro.app | `FAPRO_EMAIL`, `FAPRO_PASSWORD`, `FAPRO_RUT_PRUEBA` | Paso 02 "SII": estado, socios con %, representante, ventas, boletas, F29 y deuda con Tesorería. En pantalla sigue la panadería grabada; la llamada real se ve en el trace. |
| **Payku** (sandbox) | El token público y el token privado de una cuenta de pruebas | Crear la cuenta en sandbox.payku.com (des.payku.cl manda ahí). Los tokens están en Integraciones > Tokens. La API sigue en `des.payku.cl/api` y anda con esos tokens (06-12). Skill `pagos-payku` | `PAYKU_TOKEN_PUBLICO`, `PAYKU_TOKEN_PRIVADO`, `PAYKU_URL_RETORNO` | El cobro de "aclarar dudas" (PayIn) en sandbox de verdad. La historia de 12 meses va grabada, porque Payku no deja crear cobros con fecha pasada. |
| **Fintoc** (modo de prueba) | La llave secreta `sk_test_…` y la pública `pk_test_…` | dashboard.fintoc.com, en Para desarrolladores > Credenciales, en modo de prueba. Para entrar al banco de prueba: un RUT de empresa mayor a 45.000.000 con la clave `jonsnow` | `FINTOC_SECRET_KEY`, `FINTOC_PUBLIC_KEY` | El momento "conectar banco": el widget en el navegador y los movimientos en el servidor. El `link_token` nunca va al navegador. |
| **Croma** (sanciones CMF) | Una API key de organización (`croma_test_…` o `croma_live_…`) | platform.usecroma.com. Cada búsqueda gasta 1 crédito; `npm run conexiones` dice cuántos quedan | `CROMA_API_KEY` | En la demo va grabado y ficticio (Inversiones Del Sur sancionada). La key sirve para mostrar una búsqueda real en el trace. |
| **ElevenLabs** | La API key del evento y el id del agente | La key la entregan los organizadores (en elevenlabs.io está en la sección de API keys de la cuenta). El agente se crea en ElevenAgents, como privado. Skill `agentes-de-voz-elevenlabs` | `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID` | La entrevista de voz. Sin key, la pantalla pasa la entrevista grabada (`usarGrabacion`). |
| **HiGestio** (sistema de ventas) | La llave de financiamiento y el subdominio de un negocio cuyo dueño dio permiso | La llave ya está en el `.env` (es la misma `FINANCIAMIENTO_LLAVE` que tiene la API de HiGestio). El permiso se da agregando el subdominio a `FINANCIAMIENTO_NEGOCIOS` en HiGestio. Ruta: `GET /api/financiamiento/negocios/:subdominio/ventas` | `HIGESTIO_API_URL`, `HIGESTIO_FINANCIAMIENTO_LLAVE`, `HIGESTIO_SUBDOMINIO_PRUEBA` | Lo que el negocio vende de verdad, mes a mes, con el efectivo del mostrador que no pasa por ninguna pasarela. En la demo va la panadería grabada (`panaderialosaromos`), que calza con el SII, Payku y el banco. El negocio real de prueba nunca sale en pantalla. |
| Claude o Velum | La key del equipo, o la URL y key del gateway de Velum | Ya está en el núcleo `kit/agente-produccion` (`ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`, `MODELO`) | — | El agente. No necesita adaptador aquí. |
| Valor de la UF | Nada | mindicador.cl, sin clave | se pasa como `valorUf` | `ventas_uf_anual` del checklist |
| ClaveÚnica | Nada | — | — | Pantalla simulada. No se conecta. |
| Deudas en la CMF | Nada para la demo | PDF ficticio. La API de la CMF (api.cmfchile.cl) pide un formulario y es opcional | — | Lo que el banco pide aparte. |

## Lo que trae la demo (todo ficticio)

Panadería Los Aromos SpA, RUT 76.543.210-K, desde el 2 de marzo de 2020 (81 meses), Ñuñoa. Los RUT de las personas son de relleno (11.111.111-1, 22.222.222-2, 77.777.777-7) y los correos son `@example.com`.

| Dato | Valor | De dónde |
|---|---|---|
| Socios | Carla Muñoz Reyes 55%, Pedro Rojas Vera 33%, Inversiones Del Sur Ltda. 12% | Fapro (socios y carpeta dicen lo mismo, así que quedan validados) |
| Representante | Carla Muñoz Reyes | Fapro |
| Sanción | Inversiones Del Sur Ltda., 1 multa ficticia de 2025. Hay un parecido de nombre que no cuenta | Croma |
| Ventas al mes en el SII (boletas + facturas, con IVA) | $7,9 M en promedio | Fapro |
| Cobros en Payku | $7,8 · 5,0 · 4,6 · 5,1 · 5,0 · 5,2 · 5,0 · 5,1 · 5,3 · 7,0 · 5,3 · 5,6 M (dic-25 a nov-26), promedio $5,5 M | Payku (905 cobros) |
| Efectivo | $2,4 M al mes, parejo, depositado cada semana | Fintoc (204 movimientos) |
| Sistema de ventas | Lo vendido menos lo devuelto es lo declarado al SII (a un par de pesos); el efectivo del mostrador es lo depositado; débito más crédito es lo cobrado por Payku. Cliente más grande 8,8% | HiGestio (`panaderialosaromos`) |
| Señales para `riesgo` | anulados 1,7%, recurrentes 78%, cliente más grande 12,6% | `senalesDeCobros` |
| F29 | 12 de 12 declarados, sin observaciones, sin deudas con Tesorería, sin bienes raíces | Fapro |
| Tamaño | Microempresa, tramo 4 (unas 2.000 UF al año). Con $7,9 M al mes no alcanza a pequeña empresa | Fapro |

La duda 01 de la pantalla sale tal cual de `d.cruce.promedio`: declaró $8 M, el SII dice $7,9 M, Payku $5,5 M y los $2,4 M que faltan aparecen como depósitos en efectivo en el banco. Con `subdominioHigestio`, el sistema de ventas lo confirma desde el mostrador: `d.cruce.erp` y `d.cruce.efectivoErp`.

## Negocios de prueba y Fapro simulado (todo ficticio)

Para probar el flujo de una empresa real sin datos reales. `src/negocios-de-prueba.ts` arma tres negocios con 24 meses de SII y entre 12 y 16 meses en HiGestio. Los dos lados salen de ahí y cuadran al peso:

| Subdominio en HiGestio | Empresa (RUT ficticio) | Representante | Qué tiene |
|---|---|---|---|
| `almacenlastresmarias` | Comercial Las Tres Marias SpA (77.910.234-3) | 15.432.871-8 | Todo cuadra. Boletas, efectivo y débito. |
| `distribuidoraelperno` | Distribuidora El Perno SpA (77.920.345-K) | 13.877.612-3 | Más de la mitad en facturas. Un cliente se lleva el 23 % y casi un tercio de las facturas es a crédito. |
| `panaderiaelmolino` | Panadería y Cafetería El Molino SpA (77.930.456-6) | 17.605.942-7 | En agosto y septiembre de 2026 declaró al SII más de lo que registró. La auditoría lo marca como "no cuadra". |

- **HiGestio:** las ventas las carga `scripts/semillar-negocios-de-prueba.js` de higestio-backend, con el JSON de `npm run negocios-de-prueba -- <archivo>`.
- **Fapro simulado:** `src/fapro-simulado.ts`. El servidor de `modules/entrevista` lo atiende en `/fapro-simulado` cuando `FAPRO_SIMULADO=1`. Con `FAPRO_BASE_URL=<servidor>/fapro-simulado`, `fapro.ts` lo consulta sin cambios. Mientras está así, Fapro de verdad no se usa.
  - El login acepta cualquier correo y clave.
  - La Clave SII es `FAPRO_SIMULADO_CLAVE_SII`. Si no está puesta, sirve cualquiera de 4 caracteres o más.
  - Después de vincular, queda "sincronizando" `FAPRO_SIMULADO_DEMORA_MS` (por defecto, 5 s).
- Las pruebas están en `pruebas/fapro-simulado.prueba.ts`, dentro de `npm run probar`.

## El modelo de riesgo de Marco

```ts
import { armarExpediente, riesgo } from './src/index.ts';

const { expediente } = await armarExpediente('76.543.210-K', {
  razonSocial: 'Panadería Los Aromos SpA', slug: 'panaderia-los-aromos', subdominioHigestio: 'panaderialosaromos',
  declarado: { montoSolicitado: 15_000_000, plazoMeses: 24, destinoFondos: 'inversion', rubro: 'panaderia', ventasMes: 8_000_000 },
});
const e = (await riesgo.evaluar(expediente)).data!;   // calificación, áreas, disparadores T1 a T13 y faltantes
const dudas = riesgo.dudasParaElAgente(e);             // qué preguntar y con qué dato a la vista
const respuestas = dudas.map((d) => riesgo.respuestaDesdeEstado(d.id, 'explicada', 'lo que dijo la pyme'));
const segunda = (await riesgo.aplicarRespuestas(e, respuestas, expediente)).data!;  // segunda calificación y filtro
```

- **Cómo arma cada fuente.**
  - **FA:** Fapro con su envoltorio `{status, data}`. Van el perfil (sale de la carpeta y la categoría), los socios, los representantes, la carpeta, el resumen mensual, la deuda TGR y la categoría. Las boletas no van: el resumen ya las incluye.
  - **ERP:** HiGestio por mes, convertido en un documento de venta por tipo de documento, una nota de crédito por lo devuelto y un pago por medio de pago (el efectivo va a la caja). Suma los movimientos del banco de Fintoc.
  - **CR:** una búsqueda en Croma por la empresa, la representante y cada socio.
  - **KYC:** simulado. **DEC:** lo que declara la pyme.
- **Mapeo de estados.** Validada pasa a `dato_aportado`, explicada a `explicada` y abierta a `sin_respuesta`.
- **Con la panadería grabada** (modelo 0.4.0; con el 0.5.1 de b3b57b8 da 62,9). Primera calificación 63,3, tramo medio, amarillo. Se activan T10 (no alcanza a pagar la cuota: DSCR 0,49) y T5 (diciembre y septiembre altos). Con las dos explicadas, la segunda calificación es 65, verde, y pasa el filtro. Lo que no calza con el guion está en `../riesgo-con-nuestros-datos.md`.

## Lo que falta decidir

1. **Dónde van en el repo del equipo.** Propuesta: `modules/conexiones/` con `src/` tal cual, y los grabados en `demo/fixtures/` (`GRABADOS_DIR`). Commit `[conexiones]`. La regla actual solo deja tocar `modules/web`, así que lo decide Danilo.
2. **Definiciones para Marco.** `pctRecurrentes` es la parte de la plata que viene de clientes que pagaron en 3 meses distintos o más. `concentracionTop1` es la parte que viene del cliente que más paga. Si Marco las quiere distintas, se cambian en `senalesDeCobros`.
3. **Juicios (`causas`).** No hay fuente todavía y quedan en 0. Falta ver si Croma tiene un dataset de causas.
4. **Fapro real.** Los formatos salen de su documentación. Con la cuenta de esta noche, correr `npm run conexiones -- fapro --grabar` con la empresa de prueba y revisar que la carpeta tributaria traiga las mismas llaves.

## Cuidados

- Las claves se leen del entorno y solo en el servidor. El navegador recibe el token del widget de Fintoc, la llave pública y el token de un solo uso de ElevenLabs. Nada más.
- Los errores llevan la ruta, nunca la query (Fintoc manda el `link_token` ahí) ni los headers.
- Fapro y Payku responden algunos errores con HTTP 200: los adaptadores revisan `status` siempre.
- `.env` está en `.gitignore`.
