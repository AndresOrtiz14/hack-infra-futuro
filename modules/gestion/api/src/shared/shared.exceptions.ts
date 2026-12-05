import { ErrorDeNegocio } from '@shared/error-de-negocio';

/**
 * LAS EXCEPCIONES QUE LANZA EL PROPIO `@shared`, Y NINGUNA MÁS.
 *
 * La regla de reparto es simple: si la lanza un value object o una pieza de
 * infraestructura compartida (`Rut`, `Money`, el cofre, el contexto de
 * sucursal), vive acá. Si la lanza una regla de negocio de un módulo, vive en
 * el `<modulo>.exceptions.ts` de ese módulo, aunque se parezca a otra.
 *
 * No hay una base intermedia tipo `SharedException`: estas cuelgan directo de
 * `ErrorDeNegocio`. Agrupar por "vive en shared" no dice nada útil —a
 * diferencia de un módulo, que sí es una frontera de negocio— y sería un nivel
 * de herencia que no se usa para nada.
 */

// ---------- Value objects del núcleo compartido ----------

export class RutInvalidoException extends ErrorDeNegocio {
  readonly code = 'RUT_INVALIDO';

  constructor(raw: unknown) {
    super(`RUT inválido: "${String(raw)}"`);
  }
}

export class MontoInvalidoException extends ErrorDeNegocio {
  readonly code = 'MONTO_INVALIDO';

  constructor(valor: unknown) {
    super(`Monto inválido: "${String(valor)}" (CLP exige un entero finito)`);
  }
}

export class EmailInvalidoException extends ErrorDeNegocio {
  readonly code = 'EMAIL_INVALIDO';

  constructor(raw: unknown) {
    super(`Ese correo no es válido: "${String(raw)}"`);
  }
}

export class IdInvalidoException extends ErrorDeNegocio {
  readonly code = 'ID_INVALIDO';

  constructor(valor: unknown) {
    super(`Id de entidad inválido: "${String(valor)}"`);
  }
}

export class TasaIvaInvalidaException extends ErrorDeNegocio {
  readonly code = 'TASA_IVA_INVALIDA';

  constructor(codigo: unknown) {
    super(`Tasa de IVA inválida: "${String(codigo)}" (Chile admite '19' o '0')`);
  }
}

// ---------- El cofre (cifrado de certificados y fotos) ----------

/**
 * Se le dice al comerciante que no es culpa suya, sin darle el plano del
 * servidor.
 *
 * La separación no es cosmética. El mensaje viejo decía el nombre exacto de la
 * variable de entorno y el comando para generar la llave: eso es un plano del
 * servidor y no tiene por qué llegarle a un navegador cualquiera. Va en
 * `detalleTecnico`, que el filtro registra en el log y nunca serializa.
 */
export class LlaveMaestraNoDisponibleException extends ErrorDeNegocio {
  readonly code = 'LLAVE_MAESTRA_NO_DISPONIBLE';

  constructor(readonly detalleTecnico: string) {
    super(
      'No podemos guardar ni abrir datos protegidos (certificados digitales, fotos de vouchers) en este momento. Es una configuración ' +
        'del servidor y no algo de tu negocio, así que lo tenemos que revisar nosotros.',
    );
  }
}

export class NoSePudoAbrirException extends ErrorDeNegocio {
  readonly code = 'BOVEDA_NO_SE_PUDO_ABRIR';

  constructor() {
    // A propósito NO dice por qué falló: si el mensaje distinguiera "llave
    // equivocada" de "dato alterado", sería una pista para quien esté probando.
    // Esa reserva vale igual ahora que el texto llega al navegador.
    super(
      'No pudimos abrir un dato guardado de tu negocio. Puede estar dañado, o el servidor no ' +
        'tiene la llave con que se guardó. Esto no se arregla desde la aplicación: avísanos.',
    );
  }
}

// ---------- Contexto de sucursal ----------

/**
 * Es un `ErrorDeNegocio` y no un `Error` pelado para que llegue al cliente como
 * 409 con un código estable en vez de un 500. El front lo usa para abrir el
 * selector de local: "elegí en qué local estás trabajando" es una acción que el
 * usuario puede tomar, no una falla del sistema.
 */
export class SinSucursalActivaException extends ErrorDeNegocio {
  readonly code = 'SIN_SUCURSAL_ACTIVA';

  constructor(operacion: string) {
    super(
      `Elige en qué local estás trabajando para ${operacion}. ` +
        'Las ventas, los movimientos de caja y el stock salen de un local concreto, ' +
        'no de la vista consolidada.',
    );
  }
}

/**
 * Quien no es administrador y no tiene local asignado trabaja en la casa
 * matriz mientras le asignan uno. Si el negocio no tiene casa matriz (no
 * debería pasar: la crean el alta y la migración de sucursales), no hay dónde
 * ponerlo, y dejarlo mirar todos los locales sería justo lo que no se quiere.
 */
export class LocalSinAsignarException extends ErrorDeNegocio {
  readonly code = 'LOCAL_SIN_ASIGNAR';

  constructor() {
    super('Tu administrador tiene que asignarte el local donde trabajas en Usuarios antes de que puedas seguir.');
  }
}

// ---------- Correo ----------

/**
 * ANTES ESTA EXTENDÍA `Error` A SECAS, y por eso el filtro no la reconocía:
 * respondía 500 genérico y el motivo real se perdía. Ahora tiene `code` y viaja
 * como lo que es.
 *
 * Quien la atrapa decide si es grave: que falle el correo de bienvenida no
 * puede tumbar el alta de un negocio, pero que falle el de recuperación de
 * contraseña sí hay que decirlo, porque si no la persona se queda mirando una
 * bandeja vacía sin saber que no va a llegar nada.
 */
export class NoSePudoEnviarElCorreoException extends ErrorDeNegocio {
  readonly code = 'NO_SE_PUDO_ENVIAR_EL_CORREO';

  constructor(motivo: string) {
    super(`No pudimos enviar el correo: ${motivo}`);
  }
}

// ---------- Contraseñas ----------

/**
 * LA CONTRASEÑA NUEVA SE ADIVINA DEMASIADO FÁCIL: es de las más usadas, o
 * lleva adentro el usuario o la dirección del negocio.
 *
 * Vive acá y no en identidad porque la lanza `politica-de-claves.ts`, que es
 * de `@shared`: la usan identidad (cambiar o reponer la clave, crear un
 * usuario) y tenancy (la clave del admin al registrar el negocio), y ninguno
 * de los dos puede importar al otro.
 *
 * Responde 400 (tabla del filtro): no choca con el estado del negocio, es el
 * dato que vino en el pedido el que no sirve. El mensaje dice qué cambiar.
 */
export class ClaveInseguraException extends ErrorDeNegocio {
  readonly code = 'CLAVE_INSEGURA';

  constructor(motivo: string) {
    super(motivo);
  }
}
