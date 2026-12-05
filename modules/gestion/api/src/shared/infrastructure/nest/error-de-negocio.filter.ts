import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';

/** Código Postgres de "invalid_text_representation" (ej. un string que no es un UUID válido
 * entrando a una columna `uuid`, como un `:id` de ruta escrito a mano por un cliente). */
const PG_INVALID_TEXT_REPRESENTATION = '22P02';

/** Código Postgres de "unique_violation": dos filas donde el índice deja una sola. */
const PG_UNIQUE_VIOLATION = '23505';

/**
 * LOS CHOQUES DE ÍNDICE ÚNICO QUE SON UNA REGLA DEL NEGOCIO.
 *
 * Un índice único no es solo una defensa técnica: hay unos pocos que son LA
 * regla, la que decide cuando dos personas hacen lo mismo al mismo tiempo y la
 * comprobación previa del caso de uso vio el camino libre en las dos pantallas.
 * Cuando ese choque llega hasta acá, el usuario recibía "Error interno del
 * servidor" por algo que entiende perfectamente y que se arregla mirando la
 * pantalla de nuevo.
 *
 * La tabla es explícita y corta a propósito, igual que la de arriba: un choque
 * que no esté acá sigue siendo un 500, porque no sabemos contarlo en palabras
 * del comerciante y esconderlo como 409 sería mentirle.
 */
export const CHOQUE_POR_INDICE: Record<string, { code: string; message: string } | undefined> = {
  // LO REPETIDO QUE CARGA EL COMERCIANTE. Cada caso de uso pregunta antes de
  // guardar y contesta con más detalle (de quién es el RUT, qué número), así
  // que estas entradas son la red para cuando dos personas cargan lo mismo a
  // la vez, o para un camino que se olvidó de preguntar. Los `code` son los
  // mismos de esas excepciones: el front no tiene que distinguir por dónde
  // llegó el choque. Los nombres raros los calculó TypeORM en la migración
  // SoportePersistencia, y un test comprueba que alguna migración los cree.
  UQ_b8c76910f26711bfc904978ff8e: {
    code: 'RUT_PROVEEDOR_DUPLICADO',
    message:
      'Ya hay un proveedor con ese RUT, en la lista o entre los quitados. Búscalo en Proveedores antes de crearlo de nuevo.',
  },
  UQ_compras_facturas_folio_vigente: {
    code: 'FACTURA_COMPRA_REPETIDA',
    message:
      'Esa compra de ese proveedor, con ese papel y ese número, ya está cargada. Búscala en Compras, en todas las de ese proveedor, antes de cargarla de nuevo.',
  },
  UQ_cd3955a99564611349ce50cf704: {
    code: 'NOMBRE_CATEGORIA_GASTO_DUPLICADO',
    message: 'Ya existe una categoría de gasto con ese nombre. Usa esa o ponle otro nombre.',
  },
  IDX_d342bc2f1c9012f5a380b61138: {
    code: 'RUT_CLIENTE_DUPLICADO',
    message: 'Ya existe un cliente con ese RUT. Búscalo en Clientes antes de crearlo de nuevo.',
  },
  // Un negocio repite el texto de un código de invitación que ya tiene. Es
  // único por negocio (migración 1785710100000), así que el de otro no choca.
  // Dos productos con el mismo SKU (migración 1786200000000). El repositorio
  // ya lo traduce al guardar; esto es la red para otro camino que escriba.
  UQ_catalogo_productos_sku: {
    code: 'SKU_DUPLICADO',
    message: 'Ya hay un producto con ese SKU. Usa otro o búscalo en Productos.',
  },
  // Dos personas con el mismo usuario de entrada en un negocio (migración
  // 1788150000000, #154 de la lista del 29-11). El alta y la corrección
  // preguntan antes y dicen cuál; esto es la red para el doble clic.
  UQ_identidad_usuarios_tenant_username: {
    code: 'USERNAME_DUPLICADO',
    message:
      'Ya hay otra persona con ese usuario de entrada. Búscala en Usuarios, también entre las desactivadas, o elige otro.',
  },
  UQ_tenancy_codigos_invitacion_tenant_codigo: {
    code: 'CODIGO_INVITACION_DUPLICADO',
    message: 'Ya tienes un código de invitación con ese texto. Usa ese o elige otro.',
  },
  IDX_5413c14ebe42cad083da77c5fd: {
    code: 'CODIGO_PRODUCTO_DUPLICADO',
    message:
      'Ya existe un producto con ese código. Búscalo en Productos, también entre los desactivados, antes de crearlo de nuevo.',
  },
  // Un pedido va en una sola parada por entregar o entregada (migración
  // 1788135000000): el "no estaba" sí puede volver a salir otro día.
  UQ_despacho_paradas_pedido_en_curso: {
    code: 'PEDIDO_YA_VA_EN_OTRA_RUTA',
    message:
      'Ese pedido ya va en otra ruta, por entregar o entregado. Márcalo o cierra esa ruta antes de ponerlo en esta.',
  },
};

/**
 * LOS CÓDIGOS QUE NO SON CULPA DEL COMERCIANTE.
 *
 * El status normal de una excepción de dominio sale del NOMBRE del código, con
 * los patrones de `statusPara`. Eso alcanza mientras la respuesta sea 4xx,
 * porque todas esas excepciones dicen lo mismo: "tu pedido choca con el estado
 * en que está el negocio". Pero hay fallas que también viajan como excepción de
 * dominio y NO son eso: el servidor no tiene la llave con que se cifraron los
 * certificados, o un dato guardado no se puede abrir. Contestarle 409 a eso le
 * dice al comerciante "corrige lo que mandaste" por algo que él no puede ni
 * ver, y encima lo deja fuera de los logs, porque el filtro solo registra lo
 * que responde 5xx.
 *
 * Por eso la tabla es explícita y va primero: es corta a propósito, y cada
 * entrada que se agregue debería costar una discusión.
 */
const STATUS_POR_CODIGO: Record<string, number | undefined> = {
  LLAVE_MAESTRA_NO_DISPONIBLE: HttpStatus.SERVICE_UNAVAILABLE,
  BOVEDA_NO_SE_PUDO_ABRIR: HttpStatus.SERVICE_UNAVAILABLE,
  // El cobro llegó bien formado, pero el negocio no tiene configurada la cuenta
  // de ese medio: es la petición la que no se puede procesar, no un conflicto.
  MEDIO_SIN_CUENTA_CONFIGURADA: HttpStatus.UNPROCESSABLE_ENTITY,
  DESTINO_POR_MEDIO_INVALIDO: HttpStatus.UNPROCESSABLE_ENTITY,
  // O5: encender la emisión sin emisor, certificado o folios. La respuesta trae
  // `faltantes` para que la pantalla lleve a cada cosa.
  FISCAL_NO_ESTA_LISTO: HttpStatus.UNPROCESSABLE_ENTITY,
  // C3: la foto del voucher pesa de más (413) o no es JPEG (422).
  FOTO_DE_VOUCHER_DEMASIADO_GRANDE: HttpStatus.PAYLOAD_TOO_LARGE,
  FOTO_DE_VOUCHER_NO_ES_JPEG: HttpStatus.UNPROCESSABLE_ENTITY,
  // Las facturas por foto: la foto no sirve (422), el tope del día (429) y la
  // lectura sin la llave de la IA (503), que no es culpa del que manda la foto.
  IMAGEN_DE_FACTURA_INVALIDA: HttpStatus.UNPROCESSABLE_ENTITY,
  DEMASIADAS_FOTOS_HOY: HttpStatus.TOO_MANY_REQUESTS,
  // Reenviarle al cliente su factura tiene tope por documento y por día.
  DEMASIADOS_REENVIOS_HOY: HttpStatus.TOO_MANY_REQUESTS,
  LECTOR_DE_FOTOS_APAGADO: HttpStatus.SERVICE_UNAVAILABLE,
  // C5: el retiro o la reapertura no se pueden hacer así (sin motivo, sin
  // turno, sin plata, o sobre un cierre ya reemplazado): la petición es la
  // que no se puede procesar.
  RETIRO_INVALIDO: HttpStatus.UNPROCESSABLE_ENTITY,
  MOTIVO_OBLIGATORIO: HttpStatus.UNPROCESSABLE_ENTITY,
  CIERRE_NO_REABRIBLE: HttpStatus.UNPROCESSABLE_ENTITY,
  // O2: el negocio no tiene plan vigente (o está suspendido) y quiso escribir.
  // No es un conflicto con lo que mandó: es que falta pagar, y el front lo
  // distingue por el 402 para llevarlo a la pestaña del plan.
  NEGOCIO_SIN_PLAN_VIGENTE: HttpStatus.PAYMENT_REQUIRED,
  NEGOCIO_SUSPENDIDO: HttpStatus.PAYMENT_REQUIRED,
  NEGOCIO_EN_PAUSA: HttpStatus.PAYMENT_REQUIRED,
  // Se eligió un plan que ya no se vende (Pro): lo que vino en el pedido no
  // sirve, no choca con el estado del negocio.
  PLAN_NO_SE_OFRECE: HttpStatus.BAD_REQUEST,
  // O3: la pasarela de pago (Flow) no contestó o contestó algo que no se
  // entiende. No es culpa del comerciante, y así queda en el log con su detalle.
  PASARELA_NO_RESPONDE: HttpStatus.BAD_GATEWAY,
  // O1: pedir confirmar el correo sin tener correo. No choca con el estado de
  // nada: es la petición la que no tiene sobre qué trabajar.
  USUARIO_SIN_CORREO: HttpStatus.UNPROCESSABLE_ENTITY,
  // O9: el alta llegó sin aceptar los términos. Es un dato que falta en lo que
  // se mandó, igual que un campo obligatorio, no un conflicto con el negocio.
  TERMINOS_NO_ACEPTADOS: HttpStatus.BAD_REQUEST,
  // M2: el proveedor de la máquina dijo que la credencial no vale. No choca con
  // el estado del negocio: es el dato que vino en el pedido el que no sirve, y
  // el 422 deja que la pantalla lo devuelva al campo donde se pega.
  CREDENCIAL_RECHAZADA: HttpStatus.UNPROCESSABLE_ENTITY,
  // M2: el proveedor que vino en la ruta no existe, o no se conecta de esa
  // forma (la máquina simulada no acepta credenciales pegadas). Es la petición
  // la que está mal formada, no el negocio.
  PROVEEDOR_POS_DESCONOCIDO: HttpStatus.BAD_REQUEST,
  PROVEEDOR_NO_SE_CONECTA_ASI: HttpStatus.BAD_REQUEST,
  // La contraseña nueva se adivina demasiado fácil (`politica-de-claves.ts`):
  // es el dato del pedido el que no sirve, igual que una que no llega a 8.
  CLAVE_INSEGURA: HttpStatus.BAD_REQUEST,
  // Demasiados intentos fallidos con la clave: al entrar, o con la clave de
  // supervisor. Es 429 y NUNCA 401, que el front lee como "se cerró tu sesión"
  // y te saca: el cajero que se equivocó con la clave del jefe no pierde su
  // turno por eso, solo espera.
  DEMASIADOS_INTENTOS: HttpStatus.TOO_MANY_REQUESTS,
  DEMASIADOS_INTENTOS_CON_LA_CLAVE: HttpStatus.TOO_MANY_REQUESTS,
  // El guard de módulos: no está en el plan, está apagado en Configuración, o
  // no se le otorgó a la persona. Es un "no puedes entrar acá", no un choque
  // con el estado de nada, y el front lo lee como 403 igual que siempre.
  MODULO_FUERA_DEL_PLAN: HttpStatus.FORBIDDEN,
  MODULO_APAGADO: HttpStatus.FORBIDDEN,
  MODULO_NO_OTORGADO: HttpStatus.FORBIDDEN,
};

/**
 * Traduce las excepciones a HTTP sin acoplar el dominio al framework:
 *  - ErrorDeNegocio (la base de la que cuelga la excepción de cada módulo) → usa su
 *    `code` estable; 404 si el code habla de "no encontrado", 409 (conflicto de
 *    regla/estado) si no.
 *  - HttpException de Nest (validación de DTOs, etc.) → pasa tal cual.
 *  - QueryFailedError de Postgres por un id con formato inválido (ej. `:id`/`:productoId`
 *    de ruta que no es un UUID: ningún controller valida el formato antes de llegar al
 *    repositorio) → 400, no 500: es un error de INPUT del cliente, no un fallo interno.
 *  - Cualquier otra cosa → 500 genérico (y se loguea).
 */
@Catch()
export class ErrorDeNegocioFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof ErrorDeNegocio) {
      const status = this.statusPara(exception.code);
      // Una excepción de dominio que responde 5xx NO es una regla de negocio:
      // es el servidor avisando que algo suyo está mal. Sin esta línea se iría
      // en silencio, porque el `console.error` de abajo solo alcanza a lo que
      // no tiene `code`, y justamente estas son las que más cuesta diagnosticar
      // después. El `detalleTecnico` existe para eso: dice lo que el mensaje
      // NO le puede decir al comerciante (nombres de variables, rutas, cómo
      // regenerar una llave) y nunca sale por HTTP.
      //
      // Y una 4xx que TRAE `detalleTecnico` también va al log: la responde 409
      // porque el mensaje le sirve al comerciante (FOLIOS_ASIGNADOS_SIN_CARGAR le
      // dice cómo recuperar un rango que el SII ya asignó, y con 5xx la pantalla
      // lo cambiaría por "error del sistema"), pero lo que la causó solo queda acá.
      const detalle = (exception as { detalleTecnico?: string | null }).detalleTecnico;
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR || detalle) {
        console.error(`[${exception.code}]`, detalle ?? exception.message);
      }
      // Lo que la pantalla necesita para explicar el rechazo, cuando la excepción
      // lo trae (hoy, qué le falta a la emisión). Sale tal cual por HTTP, así que
      // ahí va solo lo que se le puede mostrar al comerciante. Va primero para
      // que no pueda pisar `statusCode`, `code` ni `message`.
      const datos = (exception as { datosParaLaPantalla?: Record<string, unknown> }).datosParaLaPantalla;
      res.status(status).json({ ...datos, statusCode: status, code: exception.code, message: exception.message });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const cuerpo = exception.getResponse();
      res.status(status).json(typeof cuerpo === 'string' ? { statusCode: status, message: cuerpo } : cuerpo);
      return;
    }

    if (exception instanceof QueryFailedError && this.esFormatoInvalido(exception)) {
      res
        .status(HttpStatus.BAD_REQUEST)
        .json({ statusCode: 400, code: 'ID_INVALIDO', message: 'El identificador no tiene un formato válido' });
      return;
    }

    if (exception instanceof QueryFailedError) {
      const choque = this.choqueConocido(exception);
      if (choque !== undefined) {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, ...choque });
        return;
      }
    }

    // El resumen y no el error entero: un QueryFailedError trae la consulta con
    // sus parámetros y la fila que Postgres repite en su `detail` (un hash de
    // contraseña, un correo, un RUT). Ver `resumenDelError`.
    console.error('[error] no controlado:', resumenDelError(exception));
    res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ statusCode: 500, code: 'ERROR_INTERNO', message: 'Error interno del servidor' });
  }

  private esFormatoInvalido(exception: QueryFailedError): boolean {
    const codigo = (exception.driverError as { code?: string } | undefined)?.code;
    return codigo === PG_INVALID_TEXT_REPRESENTATION;
  }

  /** El choque de un índice que sabemos contar en palabras del comerciante. */
  private choqueConocido(exception: QueryFailedError): { code: string; message: string } | undefined {
    const driver = exception.driverError as { code?: string; constraint?: string } | undefined;
    if (driver?.code !== PG_UNIQUE_VIOLATION || driver.constraint === undefined) {
      return undefined;
    }
    return CHOQUE_POR_INDICE[driver.constraint];
  }

  /**
   * Primero la tabla, después el nombre del código.
   *
   * Los patrones sobre el nombre alcanzan para casi todo y tienen la ventaja de
   * que un código bien puesto se traduce solo. Lo que no pueden es expresar un
   * 5xx: no existe nombre que produzca "esto se rompió de mi lado". La tabla es
   * la salida para esos pocos casos, y deja el motivo escrito al lado del
   * código en vez de escondido dentro de una palabra.
   *
   * Un código que no está en la tabla NO cae directo en 409: sigue pasando por
   * los patrones. El 409 del final no es un descarte, es la respuesta correcta
   * para la enorme mayoría de las excepciones de dominio.
   */
  private statusPara(code: string): number {
    const explicito = STATUS_POR_CODIGO[code];
    if (explicito !== undefined) {
      return explicito;
    }
    if (/NO_ENCONTRAD|NOT_FOUND|NO_EXISTE|INEXISTENTE/.test(code)) {
      return HttpStatus.NOT_FOUND;
    }
    if (/CREDENCIALES_INVALIDAS|NO_AUTORIZAD|UNAUTHORIZED/.test(code)) {
      return HttpStatus.UNAUTHORIZED;
    }
    return HttpStatus.CONFLICT;
  }
}
