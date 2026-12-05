/**
 * Variables de entorno para los tests E2E. Este archivo se carga vía
 * `setupFiles` de Jest (ver `test/jest-e2e.config.js`), que corre en un
 * módulo aparte ANTES de que Jest requiera el archivo del test (y por lo
 * tanto antes de cualquier `import` de `AppModule`, `EmisorEnvAdapter`,
 * `typeorm-datasource.ts`, etc.).
 *
 * Esto importa porque en TS/CommonJS un `process.env.X = ...` escrito antes
 * de un `import` en el MISMO archivo no está garantizado que corra primero
 * (depende del emit exacto y es frágil ante un reordenamiento de imports por
 * el linter) — `setupFiles` es el mecanismo que Jest ofrece justamente para
 * este caso: un módulo que se ejecuta por completo antes de cargar el
 * entorno de test de cada archivo.
 *
 * Cada suite que llame a `crearAppDePruebas()` (test/utils/app-de-pruebas.ts)
 * puede además importar las constantes de acá (TENANT_ID_PRUEBA, etc.) — el
 * `require` de Node cachea el módulo, así que reimportarlo no vuelve a
 * ejecutar las asignaciones de entorno.
 */
import { exigirBaseDePruebas } from './base-de-pruebas';

/** Tenant de prueba por defecto: un UUID fijo (no necesita existir en `tenancy_tenants`,
 * las tablas de negocio solo usan `tenant_id` como columna uuid sin FK). */
export const TENANT_ID_PRUEBA = '00000000-0000-4000-8000-000000000001';

/**
 * UNA BASE POR WORKER DE JEST, no una compartida.
 *
 * Antes todas las suites usaban `gestio_test`. Cada una limpia con TRUNCATE en
 * su `beforeAll`, así que en teoría alcanzaba; en la práctica el resultado no
 * era reproducible: la misma suite en la misma posición pasaba en una corrida y
 * fallaba en otra, con síntomas de setup (401 en todo, 404 por configuración
 * inexistente) y no de negocio.
 *
 * Con una base por worker, dos suites que corren en paralelo dejan de compartir
 * motor lógico. Y de paso desaparece la razón por la que la suite estaba
 * obligada a `--runInBand`.
 *
 * `JEST_WORKER_ID` lo pone Jest y arranca en 1. Fuera de Jest (un script que
 * importe esto) queda en 1 también, que es el comportamiento de antes.
 *
 * Y `DATABASE_URL_TEST` en el entorno la sustituye ENTERA: es lo que permite
 * correr dos suites a la vez apuntando cada una a su propia base con nombre
 * elegido a mano (`app-de-pruebas` la crea y migra si falta). Se usó para
 * verificar los paquetes de la regularización de concurrencia sin que las
 * corridas se truncaran las tablas entre sí.
 */
const WORKER = process.env.JEST_WORKER_ID ?? '1';

// Pasa por el candado antes de que nadie se conecte: la suite vacía todas las
// tablas de esta base, así que solo corre contra una local y de pruebas. Ver
// `base-de-pruebas.ts`.
export const DATABASE_URL_TEST = exigirBaseDePruebas(
  process.env.DATABASE_URL_TEST ?? `postgres://gestio:gestio_dev@localhost:5433/gestio_test_${WORKER}`,
);

process.env.DATABASE_URL = DATABASE_URL_TEST;

/**
 * Secreto con el que se firman los JWT durante los tests. Se fija explícito
 * (en vez de caer al 'dev-secret' por defecto de `jwt.strategy.ts`) para que
 * el token que emite `app-de-pruebas.ts` y el que valida el guard usen el
 * mismo valor incluso si el entorno de quien corre los tests trae otro.
 */
export const JWT_SECRET_TEST = 'e2e-secret';
process.env.JWT_SECRET = JWT_SECRET_TEST;

/** Usuario que firma las requests de los tests: admin del tenant de prueba. */
/**
 * La casa matriz del tenant de pruebas.
 *
 * Existe porque desde que el stock, la caja y las ventas son de un LOCAL, una
 * request sin local no puede escribir (ver `SucursalContext`). El helper la
 * siembra y el cliente HTTP manda `X-Sucursal` con este id, que es exactamente
 * lo que hace el front al pararse en un local.
 */
export const SUCURSAL_ID_PRUEBA = '00000000-0000-4000-8000-0000000000b1';

export const USUARIO_ID_PRUEBA = '00000000-0000-4000-8000-0000000000a1';

// Módulo fiscal en modo simulado: no exige credenciales de SimpleAPI ni
// certificado digital real (ver EmisorFijoAdapter / SimuladorFoliosAdapter,
// cableados en fiscal.module.ts cuando FISCAL_MODO !== 'simpleapi').
process.env.FISCAL_MODO = 'simulado';
process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';

// Datos dummy del emisor, de certificación. No se usan en FISCAL_MODO=simulado
// (ahí manda EmisorFijoAdapter), pero se setean igual por si el arranque
// llega a resolver EmisorEnvAdapter (DatosEmisorPort) en algún escenario.
process.env.EMISOR_RUT = process.env.EMISOR_RUT ?? '76123456-7';
process.env.EMISOR_RAZON_SOCIAL = process.env.EMISOR_RAZON_SOCIAL ?? 'Gestio SpA (Pruebas E2E)';
process.env.EMISOR_GIRO = process.env.EMISOR_GIRO ?? 'Desarrollo de Software';
process.env.EMISOR_ACTECO = process.env.EMISOR_ACTECO ?? '620100';
process.env.EMISOR_DIRECCION = process.env.EMISOR_DIRECCION ?? 'Av Siempre Viva 742';
process.env.EMISOR_COMUNA = process.env.EMISOR_COMUNA ?? 'Santiago';
// OBLIGATORIAS igual en certificación: deben venir seteadas explícitamente
// aunque el valor convencional sea '0' (ver emisor-env.adapter.ts).
process.env.EMISOR_FECHA_RESOLUCION = process.env.EMISOR_FECHA_RESOLUCION ?? '0';
process.env.EMISOR_NUMERO_RESOLUCION = process.env.EMISOR_NUMERO_RESOLUCION ?? '0';

// Apaga los pollers/crons durante los tests (igual quedan registrados y
// @nestjs/schedule los limpia solo en `beforeApplicationShutdown`, que corre
// dentro de `app.close()` — pero así no disparan trabajo real mientras la
// suite corre).
process.env.OUTBOX_POLL_ENABLED = 'false';
// El aseo del buzón borra filas publicadas: si corriera durante la suite, se
// llevaría por delante lo que otro test acaba de sembrar.
process.env.OUTBOX_PURGA_ENABLED = 'false';
process.env.FISCAL_ENVIAR_SOBRES_ENABLED = 'false';
process.env.FISCAL_CONSULTAR_VEREDICTOS_ENABLED = 'false';
// La reconsulta semanal del RUT al padrón del SII: si corriera en tests, la
// suite saldría a internet.
process.env.TENANCY_VERIFICAR_RUT_ENABLED = 'false';
// Estos tres seguían prendidos, y son crons que ESCRIBEN: el reporte diario al
// SII, la revisión de vencimientos que crea notificaciones, y el recordatorio
// de cierre de caja. Un tick de cualquiera de ellos entre dos suites explica
// exactamente el tipo de rojo que no se reproducía.
process.env.FISCAL_RCOF_ENABLED = 'false';
process.env.FISCAL_VENCIMIENTOS_ENABLED = 'false';
// El pedido automático de folios le pide folios al SII: igual corre solo en
// emisión propia, pero apagado no depende de eso.
process.env.FISCAL_PEDIDO_AUTOMATICO_ENABLED = 'false';
process.env.CAJA_RECORDATORIO_ENABLED = 'false';
// El aviso de los encargos de mañana (24-10-2026): las e2e lo corren a mano, con su reloj.
process.env.ENCARGOS_AVISO_ENABLED = 'false';
// El aseo de la campana (borra los avisos leídos de hace un mes).
process.env.NOTIFICACIONES_CADUCAR_ENABLED = 'false';
process.env.TENANCY_VENCER_TRIALS_ENABLED = 'false';
// El barrido de los cobros con máquina le pregunta al proveedor y escribe
// cobros: la suite de pagos lo corre a mano cuando lo necesita.
process.env.PAGOS_POS_BARRIDO_ENABLED = 'false';
// La renovación de los tokens de Mercado Pago: si corriera en la suite, gastaría
// los refresh tokens de las conexiones que un test acaba de crear.
process.env.PAGOS_POS_RENOVAR_ENABLED = 'false';

// La sincronización diaria con la pasarela: escribe suscripciones y pagos.
process.env.SUSCRIPCIONES_SINCRONIZAR_ENABLED = 'false';

/**
 * Cada 2 segundos en vez de los 30 de producción, para el test del cron real
 * de `outbox.e2e-spec.ts` (que espera hasta 10s a que el poller publique una
 * fila pendiente: con 30s casi nunca llegaba a tiempo).
 *
 * Tiene que vivir ACÁ y no en el propio archivo de test: `@Cron(...)` de
 * `outbox-scheduler.service.ts` lee el env var cuando se DEFINE la clase, o
 * sea al importar el módulo. En un archivo de test los `import` se ejecutan
 * antes que cualquier sentencia del cuerpo, y el import del helper ya arrastra
 * el `AppModule` entero — así que una asignación en el cuerpo del test llega
 * tarde por diseño. `setupFiles` es el único punto garantizado antes de todo.
 *
 * Que sea rápido no cuesta nada en las demás suites: el poller arranca
 * apagado (`OUTBOX_POLL_ENABLED='false'` arriba) y `manejarCron()` corta en la
 * primera línea; solo el describe que lo prende a propósito hace trabajo real.
 */
process.env.OUTBOX_POLL_CRON = '*/2 * * * * *';

/**
 * El tope de intentos de login se apaga en la suite.
 *
 * `auth.e2e-spec.ts` hace decenas de logins seguidos desde la misma IP —
 * incluidos los que prueban credenciales inválidas a propósito— y con el tope
 * de producción la suite se cortaría sola a partir del intento once. El límite
 * se prueba aparte, con su propio caso.
 */
process.env.THROTTLE_OFF = 'true';

/**
 * La llave con la que se cifra el certificado digital de cada negocio.
 *
 * Fija y a la vista a propósito: es de los tests, no protege nada. En
 * producción se genera aparte y vive solo en el entorno del servidor, porque
 * si estuviera en la base un respaldo filtrado alcanzaría para usar los
 * certificados de todos los clientes.
 */
process.env.FISCAL_LLAVE_MAESTRA = Buffer.alloc(32, 7).toString('base64');
