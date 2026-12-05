import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza clientes. */
export abstract class ErrorDeClientes extends ErrorDeNegocio {}

// ---------- Cliente ----------

/** RN-01: el nombre (razón social) del cliente es obligatorio. */
export class NombreClienteVacioException extends ErrorDeClientes {
  readonly code = 'NOMBRE_CLIENTE_VACIO';

  constructor() {
    super('El nombre del cliente no puede estar vacío');
  }
}

/**
 * RN-06: el RUT es único por tenant. Al ser una invariante ENTRE agregados, la
 * valida el caso de uso (con `existeRut` / `buscarPorRut`), no la entidad.
 */
export class RutClienteDuplicadoException extends ErrorDeClientes {
  readonly code = 'RUT_CLIENTE_DUPLICADO';

  constructor(rut: string) {
    super(`Ya existe un cliente con el RUT ${rut}`);
  }
}

/**
 * La clave no es de un administrador. Mismo código que en la caja
 * (`CLAVE_INCORRECTA`): la pantalla lo trata igual en todos lados, y NO es 401,
 * porque equivocarse al tipear la clave del jefe no te tiene que echar.
 */
export class ClaveDeAdminIncorrectaException extends ErrorDeClientes {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('Esa no es una clave de administrador. Pídele a quien administra que la escriba');
  }
}

export class ClienteNoEncontradoException extends ErrorDeClientes {
  readonly code = 'CLIENTE_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese cliente. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/**
 * RN-10: un cliente solo es "apto para factura" con RUT, razón social, giro,
 * dirección y comuna completos. Extiende `ErrorDeClientes` (no `Error`
 * a secas) para que `ErrorDeNegocioFilter` la traduzca a HTTP (409) en vez
 * de caer en el catch-all genérico de 500 — antes de este fix, un cliente sin
 * datos completos hacía que `GET /clientes/:id/datos-fiscales` respondiera
 * 500 "ERROR_INTERNO" en vez de un 4xx accionable.
 */
export class DatosTributariosIncompletosException extends ErrorDeClientes {
  readonly code = 'DATOS_TRIBUTARIOS_INCOMPLETOS';

  constructor(clienteId: string) {
    super(
      `El cliente ${clienteId} no posee los datos tributarios completos para facturación (RUT, Razón Social, Giro, Dirección, Comuna).`,
    );
  }
}

// ---------- Consumidor Final ----------

/** RN-03: el cliente Consumidor Final no lleva RUT (contraparte anónima de mostrador). */
export class ConsumidorFinalConRutException extends ErrorDeClientes {
  readonly code = 'CONSUMIDOR_FINAL_CON_RUT';

  constructor() {
    super('El cliente Consumidor Final no puede tener RUT');
  }
}

/**
 * RN-04: el cliente Consumidor Final es una pieza del sistema (contraparte
 * sembrada al crear el negocio para las boletas de mostrador) y no puede
 * desactivarse: sin ella, la venta sin cliente identificado no tiene a quién
 * imputarse y el mostrador deja de poder vender.
 */
export class ConsumidorFinalIntocableException extends ErrorDeClientes {
  readonly code = 'CONSUMIDOR_FINAL_INTOCABLE';

  constructor() {
    super('El cliente Consumidor Final no puede desactivarse');
  }
}
