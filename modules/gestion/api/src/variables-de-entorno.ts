/**
 * TODAS LAS VARIABLES DE ENTORNO QUE EL SISTEMA LEE, EN UN SOLO LUGAR.
 *
 * El sistema lee más de cincuenta variables repartidas por el código, y hasta
 * acá no había ningún lugar que dijera cuáles existen, cuáles son obligatorias
 * y qué pasa si faltan. `.env.example` documentaba seis y avisaba que las demás
 * "son secretos del dueño".
 *
 * El problema no es la documentación: es que varias fallaban ABIERTAS. Sin
 * `JWT_SECRET` la app firmaba con una cadena del repositorio; sin `FISCAL_MODO`
 * emitía de mentira; sin `ADMIN_INICIAL_PASSWORD` todo negocio nuevo nacía con
 * la misma clave (desde el 29-11-2026 producción ya no la usa). Cada una es un issue propio; esto cierra la clase entera:
 * declarar qué hace falta y no arrancar sin ello.
 *
 * El criterio es el que ya usa `origenesPermitidos()` en `main-config.ts`:
 * mejor un servicio que no levanta —y eso se ve en el healthcheck— que uno que
 * levanta mal y no se ve nunca.
 *
 * `variables-de-entorno.spec.ts` verifica que esta lista no se quede vieja:
 * recorre el código buscando lecturas de `process.env` y falla si alguna no
 * está declarada acá.
 */

/** Cuándo hace falta la variable. */
export type Exigencia =
  /** Sin ella no se arranca en producción. Fuera de producción hay default. */
  | 'produccion'
  /** Nunca bloquea el arranque: tiene un default razonable, o es un interruptor. */
  | 'opcional';

export interface VariableDeEntorno {
  nombre: string;
  /** Para qué sirve, en una línea. */
  para: string;
  exigencia: Exigencia;
  /** Si al faltar el riesgo no es "no anda" sino "anda mal y no se nota". */
  fallaAbierta?: boolean;
}

export const VARIABLES_DE_ENTORNO: readonly VariableDeEntorno[] = [
  // --- Lo que no puede faltar en producción ---
  {
    nombre: 'NODE_ENV',
    para: 'Qué entorno es. En "production" se endurecen CORS, Swagger y estas mismas reglas.',
    exigencia: 'opcional',
  },
  { nombre: 'DATABASE_URL', para: 'La conexión a Postgres.', exigencia: 'produccion' },
  {
    nombre: 'JWT_SECRET',
    para: 'Con qué se firman las sesiones.',
    exigencia: 'produccion',
    fallaAbierta: true,
  },
  {
    nombre: 'JWT_REFRESH_SECRET',
    para: 'Con qué se firma el token que renueva la sesión.',
    exigencia: 'produccion',
    fallaAbierta: true,
  },
  {
    nombre: 'CORS_ORIGINS',
    para: 'Qué orígenes pueden llamar a la API. Sin esto, en producción no se permite ninguno.',
    exigencia: 'produccion',
  },
  {
    nombre: 'FISCAL_MODO',
    para: 'Con qué se emite: simpleapi, propio o simulado.',
    exigencia: 'produccion',
    fallaAbierta: true,
  },
  {
    nombre: 'FISCAL_LLAVE_MAESTRA',
    para: 'Con qué se cifran los certificados digitales. Perderla es perder todos los certificados.',
    exigencia: 'produccion',
  },
  {
    nombre: 'ADMIN_INICIAL_PASSWORD',
    // Desde el 29-11-2026 producción no la usa: el admin que se siembra cuando
    // el alta se cae a la mitad nace con una clave al azar (#151).
    para: 'Clave del admin que se siembra fuera de producción (la demo y las pruebas). En producción no se usa.',
    exigencia: 'opcional',
  },

  // --- El emisor ante el SII (hace falta solo si se emite de verdad) ---
  {
    nombre: 'URL_PUBLICA',
    para: 'De dónde cuelga la consulta pública que va en el QR del ticket. Por defecto https://higestio.com.',
    exigencia: 'opcional',
  },
  { nombre: 'EMISOR_RUT', para: 'RUT del emisor de los documentos.', exigencia: 'opcional' },
  { nombre: 'EMISOR_RAZON_SOCIAL', para: 'Razón social del emisor.', exigencia: 'opcional' },
  { nombre: 'EMISOR_GIRO', para: 'Giro del emisor.', exigencia: 'opcional' },
  { nombre: 'EMISOR_ACTECO', para: 'Código de actividad económica del emisor.', exigencia: 'opcional' },
  { nombre: 'EMISOR_DIRECCION', para: 'Dirección del emisor.', exigencia: 'opcional' },
  { nombre: 'EMISOR_COMUNA', para: 'Comuna del emisor.', exigencia: 'opcional' },
  {
    nombre: 'EMISOR_FECHA_RESOLUCION',
    para: 'Fecha de la resolución del SII que autoriza a emitir.',
    exigencia: 'opcional',
  },
  { nombre: 'EMISOR_NUMERO_RESOLUCION', para: 'Número de esa resolución.', exigencia: 'opcional' },
  {
    nombre: 'SII_AMBIENTE',
    para: 'Certificación o producción, para la emisión propia.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FOLIOS_A_MANO',
    para: 'En modo propio, volver a cargar el CAF a mano en vez de pedírselo al SII.',
    exigencia: 'opcional',
  },
  // LA CASILLA DE INTERCAMBIO. Es el correo donde otras empresas le mandan al
  // comerciante los documentos que le emiten, y su dirección va estampada
  // dentro de cada DTE que emitimos. Sin esto el sistema no recibe nada, pero
  // sigue emitiendo: por eso son opcionales.
  {
    nombre: 'CASILLA_LLAVE',
    para: 'La llave que comparte el servicio de correo de Cloudflare para entregar los correos de la casilla de facturas. Sin ella no entra ninguno. Al menos 32 caracteres.',
    exigencia: 'opcional',
  },
  {
    nombre: 'ANTHROPIC_API_KEY',
    para: 'La llave de la API de Claude, para leer las facturas que llegan por foto. Sin ella el QR de fotos no recibe nada y no se gasta nada. Conviene ponerle un tope de gasto en la consola de Anthropic.',
    exigencia: 'opcional',
  },
  {
    nombre: 'CASILLA_DOMINIO',
    para: 'El dominio de la casilla de facturas de los negocios. facturas.higestio.com por defecto.',
    exigencia: 'opcional',
  },
  { nombre: 'INTERCAMBIO_CORREO', para: 'La dirección de la casilla de intercambio.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_IMAP_HOST', para: 'Servidor IMAP donde se leen los documentos que llegan.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_IMAP_PUERTO', para: 'Puerto IMAP. 993 por defecto.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_USUARIO', para: 'Usuario de la casilla de intercambio.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_CLAVE', para: 'Clave de la casilla de intercambio.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_SMTP_HOST', para: 'Servidor SMTP por donde salen las respuestas.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_SMTP_PUERTO', para: 'Puerto SMTP. 587 por defecto, 465 si es TLS directo.', exigencia: 'opcional' },
  {
    nombre: 'INTERCAMBIO_RESPONDER_A',
    para: 'A quién contestarle en vez de al remitente. El SII lo pide durante la certificación.',
    exigencia: 'opcional',
  },
  { nombre: 'INTERCAMBIO_CONTACTO', para: 'Nombre de la persona de contacto en las respuestas.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_FONO', para: 'Teléfono de contacto en las respuestas.', exigencia: 'opcional' },
  { nombre: 'INTERCAMBIO_RECINTO', para: 'Dónde se recibe la mercadería, para el recibo.', exigencia: 'opcional' },
  { nombre: 'CERTIFICADO_PASSWORD', para: 'Clave del certificado digital .pfx.', exigencia: 'opcional' },
  { nombre: 'CERTIFICADO_PFX_PATH', para: 'Ruta al certificado digital.', exigencia: 'opcional' },
  {
    nombre: 'CERTIFICADO_PFX_BASE64',
    para: 'El certificado digital embebido, como alternativa a la ruta.',
    exigencia: 'opcional',
  },
  { nombre: 'PFX_PATH', para: 'Ruta al certificado (nombre viejo).', exigencia: 'opcional' },
  { nombre: 'PFX_BASE64', para: 'Certificado embebido (nombre viejo).', exigencia: 'opcional' },

  // --- El proveedor SimpleAPI ---
  { nombre: 'SIMPLEAPI_KEY', para: 'Credencial del proveedor de emisión.', exigencia: 'opcional' },
  { nombre: 'SIMPLEAPI_URL', para: 'Endpoint del proveedor.', exigencia: 'opcional' },
  {
    nombre: 'SIMPLEAPI_SERVICIOS_URL',
    para: 'Endpoint de servicios auxiliares del proveedor.',
    exigencia: 'opcional',
  },
  { nombre: 'SIMPLEAPI_AMBIENTE', para: 'Certificación o producción, en el proveedor.', exigencia: 'opcional' },
  {
    nombre: 'FISCAL_SIMULADOR_VEREDICTO',
    para: 'Qué contesta el simulador del SII. Solo para desarrollo y pruebas.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_SIMULADO_EN_PRODUCCION',
    para: 'Declara a propósito que producción vende sin emitir ante el SII.',
    exigencia: 'opcional',
  },

  // --- Cobros con tarjeta ---
  { nombre: 'TUU_API_URL', para: 'Endpoint del terminal TUU.', exigencia: 'opcional' },
  { nombre: 'TUU_TIMEOUT_MS', para: 'Cuánto se espera al terminal TUU.', exigencia: 'opcional' },
  { nombre: 'MERCADOPAGO_API_URL', para: 'Endpoint de Mercado Pago.', exigencia: 'opcional' },
  { nombre: 'MERCADOPAGO_TIMEOUT_MS', para: 'Cuánto se espera a Mercado Pago.', exigencia: 'opcional' },
  {
    nombre: 'PAGOS_POS_ESPERA_SEGUNDOS',
    para: 'Cuánto se espera a que el cliente pase la tarjeta.',
    exigencia: 'opcional',
  },
  {
    nombre: 'TUU_SEGUNDOS_ENTRE_CONSULTAS',
    para: 'Cada cuánto, como mínimo, se le pregunta a TUU por un cobro (su límite es 1 por minuto).',
    exigencia: 'opcional',
  },
  {
    nombre: 'MERCADOPAGO_SEGUNDOS_ENTRE_CONSULTAS',
    para: 'Cada cuánto, como mínimo, se le pregunta a Mercado Pago por un cobro (avisa por webhook).',
    exigencia: 'opcional',
  },
  {
    nombre: 'PAGOS_POS_BARRIDO_CRON',
    para: 'Cada cuánto se ponen al día los cobros con máquina que siguen vivos.',
    exigencia: 'opcional',
  },
  { nombre: 'PAGOS_POS_BARRIDO_ENABLED', para: 'Apaga ese barrido.', exigencia: 'opcional' },
  {
    nombre: 'PAGOS_POS_MINUTOS_PARA_COMPLETAR_VENTA',
    para: 'Pasado este plazo, un cobro aprobado cuya venta no quedó hecha va a la bandeja y se avisa.',
    exigencia: 'opcional',
  },
  // Conectar la máquina en tres pasos (M2 del cobro integrado). Las tres de
  // Mercado Pago son opcionales: sin ellas, Mercado Pago aparece "no
  // disponible" y el resto funciona.
  {
    nombre: 'MERCADOPAGO_CLIENT_ID',
    para: 'El número de la aplicación de HiGestio en Mercado Pago, para conectar con un botón (OAuth).',
    exigencia: 'opcional',
  },
  {
    nombre: 'MERCADOPAGO_CLIENT_SECRET',
    para: 'La clave secreta de esa aplicación. Sin ella y el client id, Mercado Pago aparece "no disponible".',
    exigencia: 'opcional',
  },
  {
    nombre: 'MERCADOPAGO_WEBHOOK_SECRET',
    para: 'La clave con que se verifica la firma de los avisos de Mercado Pago. Sin ella se rechazan todos.',
    exigencia: 'opcional',
  },
  {
    nombre: 'PAGOS_POS_RENOVAR_CRON',
    para: 'Cada cuánto se renuevan los tokens de Mercado Pago por vencer. Por defecto, a las 4 de la mañana.',
    exigencia: 'opcional',
  },
  { nombre: 'PAGOS_POS_RENOVAR_ENABLED', para: 'Apaga esa renovación.', exigencia: 'opcional' },

  // --- Correo y cuentas ---
  { nombre: 'RESEND_API_KEY', para: 'Credencial para mandar correos.', exigencia: 'opcional' },
  {
    nombre: 'TURNSTILE_SECRET_KEY',
    para: 'Clave secreta del captcha de Cloudflare Turnstile al crear un negocio. Sin ella, el alta no pide captcha.',
    exigencia: 'opcional',
  },
  {
    nombre: 'CORREO_REMITENTE',
    para: 'Desde qué dirección salen los correos. Por defecto HiGestio <avisos@higestio.com>.',
    exigencia: 'opcional',
  },
  {
    nombre: 'CORREO_RESPONDER_A',
    para: 'A dónde llega lo que el comerciante contesta. Por defecto contacto@higestio.com.',
    exigencia: 'opcional',
  },
  {
    nombre: 'PLATAFORMA_CORREO_AVISOS',
    para: 'A quién le avisamos cada negocio nuevo que se registra. Por defecto contacto@higestio.com.',
    exigencia: 'opcional',
  },
  { nombre: 'GOOGLE_CLIENT_ID', para: 'Para validar el "entrar con Google".', exigencia: 'opcional' },
  {
    nombre: 'GESTIO_API',
    para: 'La URL pública de esta API, para armar los enlaces de los correos.',
    exigencia: 'opcional',
  },

  // --- Los crons: cada uno con su horario y su interruptor ---
  { nombre: 'OUTBOX_POLL_CRON', para: 'Cada cuánto corre el poller del outbox.', exigencia: 'opcional' },
  { nombre: 'OUTBOX_POLL_ENABLED', para: 'Apaga el poller del outbox.', exigencia: 'opcional' },
  { nombre: 'OUTBOX_POLL_LIMITE', para: 'Cuántas filas procesa el poller por corrida.', exigencia: 'opcional' },
  { nombre: 'OUTBOX_BACKOFF_BASE_SEG', para: 'Base del backoff al reintentar un evento.', exigencia: 'opcional' },
  { nombre: 'OUTBOX_BACKOFF_TECHO_SEG', para: 'Techo de ese backoff.', exigencia: 'opcional' },
  // El aseo del buzon (27-08): sin el, la tabla mas consultada crece para siempre.
  {
    nombre: 'OUTBOX_RETENCION_DIAS',
    para: 'Cuantos dias se guarda un evento ya publicado antes de borrarlo (default 90).',
    exigencia: 'opcional',
  },
  { nombre: 'OUTBOX_PURGA_CRON', para: 'Cada cuanto corre el aseo del buzon.', exigencia: 'opcional' },
  { nombre: 'OUTBOX_PURGA_ENABLED', para: 'Apaga el aseo del buzon.', exigencia: 'opcional' },
  {
    nombre: 'OUTBOX_PURGA_TANDA',
    para: 'Cuantas filas borra el aseo por tanda, para no bloquear la tabla.',
    exigencia: 'opcional',
  },
  {
    nombre: 'OUTBOX_PURGA_TANDAS_MAX',
    para: 'Cuantas tandas como maximo por corrida del aseo (presupuesto de tiempo).',
    exigencia: 'opcional',
  },
  // Las que trajo la regularizacion de concurrencia (26-08).
  {
    nombre: 'OUTBOX_MAX_INTENTOS',
    para: 'Cuantas veces se reintenta un evento antes de darlo por fracasado y avisar.',
    exigencia: 'opcional',
  },
  {
    nombre: 'OUTBOX_MARGEN_CAMINO_RAPIDO_SEG',
    para: 'Cuanto aire le deja el poller al camino rapido antes de levantar una fila recien nacida.',
    exigencia: 'opcional',
  },
  {
    nombre: 'OUTBOX_RECLAMO_TTL_SEG',
    para: 'Cuanto dura el reclamo de un lote: si el proceso muere, las filas vuelven solas al vencer.',
    exigencia: 'opcional',
  },
  { nombre: 'FISCAL_RCOF_CRON', para: 'Cada cuánto se manda el reporte diario al SII.', exigencia: 'opcional' },
  {
    nombre: 'FISCAL_RCOF_ENABLED',
    para: 'Enciende el reporte diario de boletas con true. Apagado por defecto: el SII dejó de exigirlo el 1-08-2022 (Res. Ex. 53/2022).',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_RCOF_MAX_RECHAZOS',
    para: 'Cuántos rechazos del SII aguanta un día del reporte diario antes de dejar de reenviarlo.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_RCOF_DIAS_ATRAS',
    para: 'Cuantos dias hacia atras busca el reporte diario un dia pendiente de mandar.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_RCOF_GRACIA_MIN',
    para: 'Cuanto espera antes de dar por perdido un reporte que quedo en vuelo tras un crash.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_SOBRE_GRACIA_MIN',
    para: 'Cuanto espera antes de alertar por un sobre que quedo en duda tras un crash.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_RECLAMO_SOBRE_TTL_SEG',
    para: 'Cuanto dura el reclamo de los documentos que van en un sobre.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_ENVIAR_SOBRES_CRON',
    para: 'Cada cuánto se arman y mandan los sobres al SII.',
    exigencia: 'opcional',
  },
  { nombre: 'FISCAL_ENVIAR_SOBRES_ENABLED', para: 'Apaga el envío de sobres.', exigencia: 'opcional' },
  {
    nombre: 'FISCAL_CONSULTAR_VEREDICTOS_CRON',
    para: 'Cada cuánto se consulta el veredicto del SII.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_CONSULTAR_VEREDICTOS_ENABLED',
    para: 'Apaga la consulta de veredictos.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_VENCIMIENTOS_CRON',
    para: 'Cada cuánto se revisan los CAF y certificados por vencer.',
    exigencia: 'opcional',
  },
  { nombre: 'FISCAL_VENCIMIENTOS_ENABLED', para: 'Apaga esa revisión.', exigencia: 'opcional' },
  {
    nombre: 'FISCAL_PEDIDO_AUTOMATICO_CRON',
    para: 'Cada cuánto se revisa si hay que pedirle folios al SII solo (por defecto, cada hora al minuto 40).',
    exigencia: 'opcional',
  },
  {
    nombre: 'FISCAL_PEDIDO_AUTOMATICO_ENABLED',
    para: 'Apaga el pedido automático de folios con false. Solo corre en emisión propia y sin FOLIOS_A_MANO.',
    exigencia: 'opcional',
  },
  {
    nombre: 'TENANCY_VERIFICAR_RUT_CRON',
    para: 'Cada cuánto se reconsulta al SII un RUT sin confirmar.',
    exigencia: 'opcional',
  },
  { nombre: 'TENANCY_VERIFICAR_RUT_ENABLED', para: 'Apaga esa reconsulta.', exigencia: 'opcional' },
  {
    nombre: 'TENANCY_VENCER_TRIALS_ENABLED',
    para: 'Apaga el barrido diario que vence los trials.',
    exigencia: 'opcional',
  },
  {
    nombre: 'CAJA_RECORDATORIO_CRON',
    para: 'Cada cuánto se avisa de un turno de caja sin cerrar.',
    exigencia: 'opcional',
  },
  { nombre: 'CAJA_RECORDATORIO_ENABLED', para: 'Apaga ese aviso.', exigencia: 'opcional' },
  {
    nombre: 'ENCARGOS_AVISO_CRON',
    para: 'Cada cuánto se mira si hay encargos que se retiran mañana para avisarle al dueño (default cada hora, desde las 08:00).',
    exigencia: 'opcional',
  },
  { nombre: 'ENCARGOS_AVISO_ENABLED', para: 'Con false, no se avisan los encargos de mañana.', exigencia: 'opcional' },
  {
    nombre: 'NOTIFICACIONES_CADUCAR_CRON',
    para: 'Cuándo se borran los avisos leídos de hace más de 30 días (default todos los días a las 4:10).',
    exigencia: 'opcional',
  },
  { nombre: 'NOTIFICACIONES_CADUCAR_ENABLED', para: 'Con false, no se borran los avisos leídos.', exigencia: 'opcional' },

  // --- El plan de cada negocio (O2) ---
  {
    nombre: 'PLAN_DIAS_DE_GRACIA',
    para: 'Cuántos días sigue vendiendo un negocio después de vencer su prueba (default 3).',
    exigencia: 'opcional',
  },
  {
    nombre: 'PLAN_DIAS_DE_GRACIA_PAGADO',
    para: 'Cuántos días sigue vendiendo y emitiendo un negocio que pagó y no renovó, antes de pasar a modo consulta (default 30).',
    exigencia: 'opcional',
  },
  {
    nombre: 'PLAN_DIAS_HASTA_LA_PAUSA',
    para: 'Desde qué día sin pagar un negocio que pagó solo puede vender: lo demás espera el pago (default 15).',
    exigencia: 'opcional',
  },
  {
    nombre: 'PLAN_DIAS_EXTRA_CON_REINTENTO',
    para: 'Días que se suman a la gracia mientras la pasarela sigue reintentando un cobro rechazado (default 7, tope 30).',
    exigencia: 'opcional',
  },
  {
    nombre: 'PLAN_EXIGIR_VIGENCIA',
    para: 'Con false, un negocio sin plan vigente puede seguir escribiendo. Interruptor de emergencia (default encendido).',
    exigencia: 'opcional',
  },
  {
    nombre: 'PLATAFORMA_USUARIOS',
    para: 'Ids de los usuarios de la plataforma (la consola), separados por coma. Sin ella no entra nadie a la consola.',
    exigencia: 'opcional',
  },
  {
    nombre: 'CRM_LLAVE',
    para: 'La llave con que el CRM de HiGestio lee qué negocios se registraron y cuánto lo usan (32 caracteres o más). Sin ella no lee nada.',
    exigencia: 'opcional',
  },

  // --- El cobro del plan con tarjeta (O3). Con `flow`, el arranque exige las
  //     llaves (y en producción la dirección pública): ver
  //     `exigirConfiguracionDePasarela`. ---
  {
    nombre: 'PASARELA_MODO',
    para: 'Con qué se cobra el plan: flow, simulada o apagada. Default apagada en producción y simulada fuera. La simulada no arranca en producción.',
    exigencia: 'opcional',
  },
  { nombre: 'FLOW_API_KEY', para: 'La apiKey de la cuenta de Flow. Obligatoria con PASARELA_MODO=flow.', exigencia: 'opcional' },
  {
    nombre: 'FLOW_SECRET_KEY',
    para: 'Con qué se firma cada llamado a Flow. Obligatoria con PASARELA_MODO=flow. Nunca en la base ni en el log.',
    exigencia: 'opcional',
  },
  { nombre: 'FLOW_AMBIENTE', para: 'sandbox (default) o produccion.', exigencia: 'opcional' },
  {
    nombre: 'API_URL_PUBLICA',
    para: 'La dirección pública de esta API, con /api (https://api.higestio.com/api): ahí vuelven Flow con el pago del plan y Mercado Pago con la conexión de la máquina, así que la misma dirección hay que registrarla en la aplicación de Mercado Pago. Obligatoria en producción con flow.',
    exigencia: 'opcional',
  },
  {
    nombre: 'FRONT_URL_BASE',
    para: 'Solo desarrollo: a dónde se devuelve al navegador después de pagar si su origen no está en la lista (https://higestio.com, *.higestio.com y CORS_ORIGINS). Sin ella, a https://{subdominio}.higestio.com.',
    exigencia: 'opcional',
  },
  {
    nombre: 'SUSCRIPCIONES_SINCRONIZAR_CRON',
    para: 'Cada cuánto se sincronizan las suscripciones con la pasarela (default diario, 06:00 UTC).',
    exigencia: 'opcional',
  },
  {
    nombre: 'SUSCRIPCIONES_SINCRONIZAR_ENABLED',
    para: 'Apaga la sincronización diaria con la pasarela y la revisión de inscripciones de tarjeta.',
    exigencia: 'opcional',
  },
  {
    nombre: 'SUSCRIPCIONES_INSCRIPCIONES_CRON',
    para: 'Cada cuánto se completan las inscripciones de tarjeta cuya vuelta no llegó (default cada 10 minutos).',
    exigencia: 'opcional',
  },
  {
    nombre: 'SUSCRIPCIONES_ADICIONALES_CRON',
    para: 'Cuándo se cobran los adicionales mensuales de los planes anuales (default 06:30 UTC).',
    exigencia: 'opcional',
  },

  // --- Desarrollo y operación ---
  { nombre: 'PORT', para: 'En qué puerto escucha la API. Por defecto 3220.', exigencia: 'opcional' },
  { nombre: 'TYPEORM_LOGGING', para: 'Muestra en consola las consultas SQL.', exigencia: 'opcional' },
  {
    nombre: 'SWAGGER_PUBLICO',
    para: 'Publica la documentación de la API aunque sea producción.',
    exigencia: 'opcional',
  },
  {
    nombre: 'THROTTLE_OFF',
    para: 'Apaga los topes por IP (login, alta, clave de supervisor). Solo para la suite de pruebas: en producción se ignora.',
    exigencia: 'opcional',
  },
] as const;

/** Las que faltan y hacen falta en el entorno dado. Lista vacía = todo en orden. */
export function variablesFaltantes(entorno: NodeJS.ProcessEnv = process.env): VariableDeEntorno[] {
  if (entorno.NODE_ENV !== 'production') return [];

  return VARIABLES_DE_ENTORNO.filter(
    (v) => v.exigencia === 'produccion' && (entorno[v.nombre] ?? '').trim() === '',
  );
}

/**
 * No deja arrancar si falta alguna obligatoria.
 *
 * Lista TODAS las que faltan de una vez, no la primera: quien está configurando
 * el servicio quiere una sola pasada, no descubrir la siguiente en cada deploy.
 */
export function exigirVariablesDeEntorno(entorno: NodeJS.ProcessEnv = process.env): void {
  const faltan = variablesFaltantes(entorno);
  if (faltan.length === 0) return;

  const detalle = faltan
    .map(
      (v) =>
        `  ${v.nombre}${v.fallaAbierta ? '  (si falta, el sistema anda MAL sin avisar)' : ''}\n      ${v.para}`,
    )
    .join('\n');

  throw new Error(
    `Faltan ${faltan.length} variable(s) de entorno obligatorias en producción:\n${detalle}\n` +
      'Están todas declaradas en src/variables-de-entorno.ts.',
  );
}
