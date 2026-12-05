import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza notificaciones. */
export abstract class ErrorDeNotificaciones extends ErrorDeNegocio {}

// ---------- Notificación: datos ----------

/** RN-01: el título de la notificación es obligatorio. */
export class TituloVacioException extends ErrorDeNotificaciones {
  readonly code = 'TITULO_NOTIFICACION_VACIO';

  constructor() {
    super('El título de la notificación no puede estar vacío');
  }
}

/** RN-02: el tipo de notificación debe pertenecer al catálogo cerrado. */
export class TipoNotificacionInvalidaException extends ErrorDeNotificaciones {
  readonly code = 'TIPO_NOTIFICACION_INVALIDA';

  constructor(codigo: string) {
    super(`Tipo de notificación inválido: '${codigo}'`);
  }
}

// ---------- Notificación: consulta ----------

export class NotificacionNoEncontradaException extends ErrorDeNotificaciones {
  readonly code = 'NOTIFICACION_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa notificación. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}
