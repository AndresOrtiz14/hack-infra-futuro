/**
 * Las decisiones de seguridad del arranque, aparte de `main.ts`.
 *
 * Viven en su propio archivo para poder PROBARLAS: importar `main.ts` levanta
 * la app entera (tiene un `void bootstrap()` al final), así que un test sobre
 * él arrancaría un servidor de verdad.
 */
import type { OpenAPIObject, ParameterObject, SchemaObject } from '@nestjs/swagger';

/**
 * CUÁNTOS PROXIES HAY ENTRE LA PERSONA Y LA API: dos, los dos de Railway.
 *
 * `api.higestio.com` es un CNAME directo a Railway, sin el proxy de Cloudflare
 * (`dig api.higestio.com` da `*.up.railway.app`), así que todos los saltos son
 * de Railway. Se MIDIÓ el 03-10-2026, no se supuso: un pedido desde Chile con un
 * `X-Forwarded-For` y un `X-Real-IP` inventados, contra un servicio de Railway
 * en la misma región que la API (us-west2) que registra los encabezados que le
 * llegan. Llegó así, tres veces seguidas:
 *
 *   X-Forwarded-For: 190.5.33.172, 46.151.194.130   (la persona, el borde gru1)
 *   X-Real-IP:       190.5.33.172
 *   socket:          100.64.0.x                     (la red interna de Railway)
 *
 * O sea: el borde BORRA lo que manda el cliente en esos encabezados (lo
 * inventado no llegó) y escribe dos direcciones, la de la persona y la del
 * borde por donde entró. El primer número que había acá era 1, y con 1 Express
 * tomaba la de más a la derecha, que es la del BORDE: todo el que entra a
 * Railway por Santiago tenía la misma IP, y el tope de diez ingresos por minuto
 * era de diez para todos los negocios de Chile juntos.
 *
 * Con 2 se toma la de la persona. Y sigue sin poder inventarse: aunque el borde
 * dejara pasar un `X-Forwarded-For` del cliente en vez de borrarlo, quedaría a
 * la izquierda de las dos que agrega Railway, y Express no lo mira.
 *
 * Un número y no `true`, a propósito: con `true` Express toma la IP de más a la
 * izquierda, que es la que escribiría quien llama.
 *
 * Si algún día se pone Cloudflare (u otro proxy) delante, son tres. Para volver
 * a medirlo: un pedido con encabezados inventados a un servicio de Railway que
 * registre lo que recibe (el `web` del restaurant, servido por Caddy, escribe
 * los encabezados en su log).
 */
export const SALTOS_DE_PROXY = 2;

/** Le dice a Express cuántos proxies tiene adelante. Se llama en `main.ts`. */
export function confiarEnElProxy(app: { set(clave: string, valor: unknown): unknown }): void {
  app.set('trust proxy', SALTOS_DE_PROXY);
}

/**
 * Los orígenes que pueden llamar a la API.
 *
 * `CORS_ORIGINS` es una lista separada por comas. **Sin la variable, en
 * producción no se permite ninguno**: el `cors: true` que había dejaba que
 * cualquier página de internet hiciera pedidos con la sesión del comerciante
 * abierta. En desarrollo queda abierto, que es lo que hace falta para levantar
 * el front en otro puerto.
 *
 * ACEPTA UN COMODÍN EN EL SUBDOMINIO, y no es un lujo: cada negocio entra por
 * el suyo (`sunegocio.higestio.com`), así que la lista de orígenes es abierta y
 * crece con cada cliente. Sin esto habría que agregar una entrada por negocio y
 * el día que alguien se olvide, ese cliente no puede trabajar.
 *
 * El comodín cubre UN SOLO nivel a propósito: `*.higestio.com` acepta
 * `sunegocio.higestio.com` y NO `algo.otrositio.com.higestio.com.atacante.cl`,
 * que es la forma clásica de colarse cuando el comodín se escribe a la ligera.
 */
export function origenesPermitidos(): (string | RegExp)[] | boolean {
  const configurados = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o !== '');

  if (configurados.length > 0) {
    return configurados.map((origen) =>
      origen.includes('*') ? comoPatron(origen) : origen,
    );
  }

  return process.env.NODE_ENV === 'production' ? false : true;
}

/** `https://*.higestio.com` como expresión anclada de punta a punta. */
function comoPatron(origen: string): RegExp {
  const escapado = origen.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escapado.replace(/\*/g, '[^.]+')}$`);
}

/**
 * La documentación de la API se publica solo fuera de producción.
 *
 * No es que Swagger sea inseguro: es que lista TODOS los endpoints con sus
 * cuerpos y le da un mapa completo del sistema a cualquiera que pase. Se puede
 * forzar con `SWAGGER_PUBLICO=true` para una demo.
 */
export function publicarSwagger(): boolean {
  if (process.env.SWAGGER_PUBLICO === 'true') return true;
  return process.env.NODE_ENV !== 'production';
}

/**
 * LOS TRES MODOS DE EMISIÓN QUE EL SISTEMA SABE CABLEAR.
 *
 * `simulado` está en la lista aunque `fiscal.module.ts` nunca lo compare: ahí
 * el simulador es el `return` final, o sea el destino de TODO lo que no sea
 * `simpleapi` ni `propio`. Por eso `.env.example` decía `simulado` y "andaba":
 * por accidente, no por diseño.
 */
export const MODOS_FISCALES = ['simpleapi', 'propio', 'simulado'] as const;

export type ModoFiscal = (typeof MODOS_FISCALES)[number];

/**
 * QUÉ MODO FISCAL PIDE EL ENTORNO, O NO SE ARRANCA.
 *
 * El problema que cierra: un typo, una variable que no se propagó al servicio o
 * un `.env` incompleto caían todos en el mismo lugar, el simulador, sin que
 * nada avisara. El emisor pasaba a ser un mock y los folios los inventaba
 * `SimuladorFoliosAdapter`, folios que el SII no reconoce. La venta se
 * registraba, el sistema respondía 200, el ticket salía, y no llegaba nada al
 * SII. Nadie se enteraba hasta el problema tributario, que además es del
 * comerciante y no del sistema.
 *
 * Ahora un valor que no esté en la lista no arranca, en cualquier entorno: es
 * exactamente el caso del typo, y el único momento en que se puede avisar
 * barato.
 *
 * Fuera de producción, sin variable, vale `simulado`: es lo que `.env.example`
 * documenta y lo que hace andar los tests sin configurar nada. En producción no
 * hay default, porque ahí "no dijiste nada" no puede significar "emitir de
 * mentira".
 *
 * Y en producción `simulado` pide declararlo dos veces
 * (`FISCAL_SIMULADO_EN_PRODUCCION=true`). Es a propósito: vender sin emitir es
 * una decisión de negocio con consecuencias legales, no algo que deba poder
 * quedar puesto de una demo.
 */
export function modoFiscal(): ModoFiscal {
  const configurado = (process.env.FISCAL_MODO ?? '').trim();
  const enProduccion = process.env.NODE_ENV === 'production';

  if (configurado === '') {
    if (enProduccion) {
      throw new Error(
        'Falta FISCAL_MODO. En producción no hay default: sin la variable el sistema emitía ' +
          `de mentira y respondía 200 igual. Pon uno de: ${MODOS_FISCALES.join(', ')}.`,
      );
    }
    return 'simulado';
  }

  if (!(MODOS_FISCALES as readonly string[]).includes(configurado)) {
    throw new Error(
      `FISCAL_MODO="${configurado}" no es un modo válido. Antes cualquier valor no reconocido ` +
        'caía al simulador en silencio: las ventas se registraban y no llegaba nada al SII. ' +
        `Los modos son: ${MODOS_FISCALES.join(', ')}.`,
    );
  }

  if (configurado === 'simulado' && enProduccion && process.env.FISCAL_SIMULADO_EN_PRODUCCION !== 'true') {
    throw new Error(
      'FISCAL_MODO=simulado en producción significa vender sin emitir ante el SII. Si es lo ' +
        'que se quiere, decláralo también con FISCAL_SIMULADO_EN_PRODUCCION=true.',
    );
  }

  return configurado as ModoFiscal;
}

/**
 * VALIDA EL MODO FISCAL Y LO DEJA ESCRITO TAL COMO SE VALIDÓ.
 *
 * `modoFiscal()` le saca los espacios al valor antes de mirarlo. El resto del
 * sistema no: `fiscal.module.ts`, los crons fiscales y el ambiente de emisión
 * leen `process.env.FISCAL_MODO` tal cual y lo comparan con `propio` y
 * `simpleapi`. Con `FISCAL_MODO="propio "` (un espacio al final, que no todas
 * las formas de cargar variables recortan) el arranque validaba `propio` y el
 * módulo fiscal, que veía `propio ` con su espacio, caía al simulador: la
 * venta sin emitir que esta validación existe para impedir, y sin un solo
 * aviso.
 *
 * Se arregla escribiendo de vuelta el valor ya limpio, y no tocando cada
 * lectura: queda una sola verdad y el módulo fiscal no cambia. Sirve porque
 * todas esas lecturas ocurren después del arranque (al armar los providers o
 * al correr), no al importar el archivo.
 *
 * Fuera de producción, sin la variable, deja escrito `simulado`, que es lo que
 * ya valía.
 */
export function fijarModoFiscal(): ModoFiscal {
  const modo = modoFiscal();
  process.env.FISCAL_MODO = modo;
  return modo;
}

/**
 * LOS HEADERS QUE LA API LEE EN TODA PETICIÓN, Y QUE NINGÚN CONTROLLER DECLARA.
 *
 * `AuthContextMiddleware` corre sobre `forRoutes('*')`: de ahí saca el negocio,
 * el usuario y el local de cada petición. Pero eso pasa en un middleware, no en
 * los controllers, así que el documento OpenAPI no se enteraba. Quien abría
 * `/docs` veía las rutas y no tenía forma de saber que sin `X-Sucursal` toda
 * escritura falla con `SIN_SUCURSAL_ACTIVA`.
 *
 * Van acá y no como `@ApiHeader` en cada controller por dos motivos. Uno: son
 * transversales de verdad — no son de ventas ni de caja, son de TODAS las
 * rutas, y repetir el decorador en 43 archivos es la garantía de que el día que
 * se agregue el 44 nadie se acuerde. Dos: `ventas/` y `fiscal/` no se tocan,
 * así que la vía del decorador dejaría justo esas rutas sin documentar.
 */
export const HEADERS_TRANSVERSALES: Omit<ParameterObject, 'example' | 'examples'>[] = [
  {
    name: 'X-Sucursal',
    in: 'header',
    required: false,
    description:
      'En qué local se para la petición. Sin él la sesión queda en consolidado y toda escritura ' +
      '(venta, caja, stock) falla con SIN_SUCURSAL_ACTIVA. Se IGNORA si el usuario tiene un local ' +
      'asignado: ese manda, y es lo que impide que un vendedor mire la caja de otro local cambiando ' +
      'un header. El valor "consolidado" pide ver el negocio entero.',
    schema: { type: 'string' },
  },
  {
    name: 'X-Tenant',
    in: 'header',
    required: false,
    description:
      'A qué negocio se refiere la petición. Solo sirve ANTES de tener token (login, alta del ' +
      'negocio): con un Bearer válido el negocio sale del token y este header se ignora, que es lo ' +
      'que cierra el cruce entre empresas.',
    schema: { type: 'string' },
  },
];

/** Cómo se llama el esquema del error dentro del documento. */
export const ESQUEMA_ERROR = 'ErrorDeLaApi';

/**
 * LA FORMA DEL ERROR, UNA SOLA VEZ EN TODO EL DOCUMENTO.
 *
 * Se declara como componente y las respuestas lo referencian con `$ref`. Si se
 * escribiera entero en cada respuesta, las seis de cada una de las 306
 * operaciones inflarían el documento sin decir nada nuevo.
 *
 * Los dos campos opcionales no son un descuido, son el contrato real: los
 * errores de negocio traen `code` (ver `ErrorDeNegocioFilter`) y los que tira
 * Nest por su cuenta —el 401 del `JwtGuard`, el 403 del `ModuloGuard`— traen
 * `error` en su lugar.
 */
const ESQUEMA_DEL_ERROR: SchemaObject = {
  type: 'object',
  required: ['statusCode', 'message'],
  properties: {
    statusCode: { type: 'number', example: 409 },
    code: {
      type: 'string',
      example: 'STOCK_INSUFICIENTE',
      description:
        'Código estable del error. ES CONTRATO CON EL FRONT: no cambia. Ausente en los errores ' +
        'que tira Nest por su cuenta, que traen `error`.',
    },
    message: {
      oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
      description: 'Texto para mostrarle a la persona. Es una lista cuando falla la validación de varios campos.',
    },
    error: { type: 'string', example: 'Forbidden', description: 'Solo en los errores nativos de Nest.' },
  },
};

/**
 * QUÉ PUEDE SALIR MAL EN CUALQUIER RUTA.
 *
 * Son los que produce la plomería compartida —el `JwtGuard`, el `ModuloGuard`,
 * el `ValidationPipe` y el `ErrorDeNegocioFilter`—, así que aplican a todas las
 * operaciones y ninguna los declara. Los específicos de un endpoint (el 422 de
 * tesorería, el 503 de la bóveda) NO están acá: esos son de quien los tira.
 */
const ERRORES_COMUNES: Record<string, string> = {
  '400': 'Los datos no pasan la validación (DATOS_INVALIDOS) o un identificador no tiene formato de uuid (ID_INVALIDO).',
  '401': 'Falta el token, venció, o las credenciales no sirven.',
  '403': 'El usuario no tiene el módulo que la ruta exige. El mensaje dice cuál pedirle al administrador.',
  '404': 'No existe lo que se pidió (cualquier código que termine en _NO_ENCONTRADO).',
  '409': 'La operación choca con una regla de negocio. Es el caso por defecto de todo error de dominio.',
  '500': 'Error interno. El detalle técnico queda en el log del servidor y nunca viaja en la respuesta.',
};

/** Los verbos que un PathItem de OpenAPI puede traer; el resto de sus claves no son operaciones. */
const VERBOS_HTTP = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

/**
 * LE AGREGA AL DOCUMENTO LOS ERRORES QUE NINGÚN CONTROLLER DECLARA.
 *
 * Trabaja sobre el documento ya armado en vez de pedirle un decorador a cada
 * handler, y esa es toda la gracia: son 306 operaciones, y 40 de ellas viven en
 * `ventas/` y `fiscal/`, que no se tocan. Así quedan documentadas igual.
 *
 * Lo que la operación ya declare GANA (va después en el spread): el día que
 * alguien ponga un `@ApiResponse` propio, este relleno se corre solo.
 */
export function documentarErroresComunes(documento: OpenAPIObject): OpenAPIObject {
  const respuestas = Object.fromEntries(
    Object.entries(ERRORES_COMUNES).map(([codigo, descripcion]) => [
      codigo,
      { description: descripcion, content: { 'application/json': { schema: { $ref: `#/components/schemas/${ESQUEMA_ERROR}` } } } },
    ]),
  );

  documento.components = documento.components ?? {};
  documento.components.schemas = { ...documento.components.schemas, [ESQUEMA_ERROR]: ESQUEMA_DEL_ERROR };

  for (const ruta of Object.values(documento.paths)) {
    for (const verbo of VERBOS_HTTP) {
      const operacion = ruta[verbo];
      if (operacion === undefined) continue;
      operacion.responses = { ...respuestas, ...operacion.responses };
    }
  }
  return documento;
}
