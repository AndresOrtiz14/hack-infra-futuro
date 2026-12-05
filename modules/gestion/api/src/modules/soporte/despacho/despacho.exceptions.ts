import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza despacho. */
export abstract class ErrorDeDespacho extends ErrorDeNegocio {}

// ---------- Remitos ----------

export class EstadoRemitoInvalidoException extends ErrorDeDespacho {
  readonly code = 'ESTADO_REMITO_INVALIDO';

  constructor(readonly codigoRecibido: string) {
    super(`'${codigoRecibido}' no es un estado de remito válido (borrador, emitido, facturado, anulado)`);
  }
}

/** RN-06: el correlativo del remito es un entero positivo. */
export class NumeroRemitoInvalidoException extends ErrorDeDespacho {
  readonly code = 'NUMERO_REMITO_INVALIDO';

  constructor(readonly numeroRecibido: number) {
    super(`'${numeroRecibido}' no es un correlativo de remito válido: debe ser un entero positivo`);
  }
}

/** RN-05: no se emite un remito vacío. */
export class RemitoSinItemsException extends ErrorDeDespacho {
  readonly code = 'REMITO_SIN_ITEMS';

  constructor(readonly remitoId: string) {
    super(`El remito ${remitoId} no tiene ítems: agrega al menos uno antes de emitir`);
  }
}

/** RN-01/RN-06: los ítems solo se editan y la emisión solo procede en borrador. */
export class RemitoYaEmitidoException extends ErrorDeDespacho {
  readonly code = 'REMITO_YA_EMITIDO';

  constructor(readonly remitoId: string, readonly estado: string) {
    super(`El remito ${remitoId} ya salió de borrador (estado '${estado}'): no admite esta operación`);
  }
}

/**
 * RN-09: solo un remito EMITIDO se anula. Un facturado NUNCA se anula
 * (primero corresponde anular la venta); un borrador se descarta, no se anula.
 */
export class RemitoNoAnulableException extends ErrorDeDespacho {
  readonly code = 'REMITO_NO_ANULABLE';

  constructor(readonly remitoId: string, readonly estado: string) {
    super(`El remito ${remitoId} no se puede anular en estado '${estado}': solo se anula un remito emitido`);
  }
}

/** RN-08: solo un remito EMITIDO se marca facturado (ni borrador, ni anulado, ni dos veces). */
export class RemitoNoFacturableException extends ErrorDeDespacho {
  readonly code = 'REMITO_NO_FACTURABLE';

  constructor(readonly remitoId: string, readonly estado: string) {
    super(`El remito ${remitoId} no se puede facturar en estado '${estado}': solo se factura un remito emitido`);
  }
}

/**
 * #57 (revisión del 28-11-2026): la guía se marca facturada solo con la venta
 * real que la factura. El motivo dice cuál de las condiciones no se cumple.
 */
export class VentaNoFacturaLaGuiaException extends ErrorDeDespacho {
  readonly code = 'VENTA_NO_FACTURA_LA_GUIA';

  constructor(readonly motivo: string) {
    super(`No se puede marcar la guía como facturada: ${motivo}.`);
  }
}

/**
 * #58 (revisión del 28-11-2026): anular una guía ya despachada devuelve todo
 * al stock, y lo hacía cualquiera. Mismo código que la clave de anular un
 * cobro o una compra: equivocarse al tipearla no te echa del sistema.
 */
export class ClaveParaAnularGuiaException extends ErrorDeDespacho {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('Para anular una guía hace falta la clave de un administrador. Pídele a quien administra que la escriba.');
  }
}

export class RemitoNoEncontradoException extends ErrorDeDespacho {
  readonly code = 'REMITO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese remito. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

// ---------- Ítems de remito ----------

/** RN-02: la cantidad despachada es > 0 y finita (admite decimales, ej. kg). */
export class CantidadItemRemitoInvalidaException extends ErrorDeDespacho {
  readonly code = 'CANTIDAD_ITEM_REMITO_INVALIDA';

  constructor(readonly cantidadRecibida: number) {
    super(`'${cantidadRecibida}' no es una cantidad válida para un ítem de remito: debe ser mayor que 0 y finita`);
  }
}

/** RN-03: la descripción del ítem es snapshot obligatorio (la guía se lee sin catálogo). */
export class DescripcionItemRemitoVaciaException extends ErrorDeDespacho {
  readonly code = 'DESCRIPCION_ITEM_REMITO_VACIA';

  constructor() {
    super('La descripción del ítem del remito es obligatoria');
  }
}

/** RN-04: el precio unitario del ítem es opcional, pero si viene no puede ser negativo. */
export class PrecioUnitarioRemitoNegativoException extends ErrorDeDespacho {
  readonly code = 'PRECIO_UNITARIO_REMITO_NEGATIVO';

  constructor(readonly pesos: number) {
    super(`El precio unitario de un ítem de remito no puede ser negativo (recibido: ${pesos})`);
  }
}

export class ItemRemitoNoEncontradoException extends ErrorDeDespacho {
  readonly code = 'ITEM_REMITO_NO_ENCONTRADO';

  constructor(readonly itemId: string) {
    super(`El ítem ${itemId} no pertenece a este remito`);
  }
}

// ---------- Pedidos ----------

export class PedidoNoEncontradoException extends ErrorDeDespacho {
  readonly code = 'PEDIDO_NO_ENCONTRADO';

  constructor(pedidoId: string) {
    super(`No encontramos ese pedido. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/** El pedido se anuló: su boleta no sale aunque haya quedado en una ruta. */
export class PedidoAnuladoException extends ErrorDeDespacho {
  readonly code = 'PEDIDO_ANULADO';

  constructor() {
    super('Ese pedido se anuló: no se entrega ni sale su boleta.');
  }
}

/** Ya se entregó en la ruta: tiene su boleta, y se corrige con una nota de crédito. */
export class PedidoYaEntregadoEnLaRutaException extends ErrorDeDespacho {
  readonly code = 'PEDIDO_YA_ENTREGADO_EN_LA_RUTA';

  constructor() {
    super('Ese pedido ya se entregó en su ruta: no se puede anular. Si hay que devolver algo, hazlo con una nota de crédito.');
  }
}

// ---------- Rutas de reparto ----------

/**
 * Lo que el cliente "devolvió" no calza con lo que llevaba el pedido (29-11-2026):
 * un producto que no venía, o más unidades de las que salieron. Antes pasaba, y
 * en el circuito con guía lo devuelto entraba al stock tal cual, inflándolo.
 */
export class DevolucionQueNoCalzaConElPedidoException extends ErrorDeDespacho {
  readonly code = 'DEVOLUCION_QUE_NO_CALZA';

  constructor(detalle: { descripcion: string; llevaba: number; devuelto: number } | null) {
    super(
      detalle === null
        ? 'Anotaste como devuelto algo que no viene en este pedido. Revisa lo que volvió en el camión.'
        : `Anotaste que volvieron ${detalle.devuelto} de "${detalle.descripcion}", pero el pedido llevaba ${detalle.llevaba}. Revisa lo que volvió en el camión.`,
    );
  }
}

/**
 * "Quedó fiada" con un pedido a nombre de Consumidor final (29-11-2026): no
 * tiene cuenta donde dejar la deuda, así que no se le fía.
 */
export class PedidoSinCuentaParaFiarException extends ErrorDeDespacho {
  readonly code = 'PEDIDO_SIN_CUENTA_PARA_FIAR';

  constructor() {
    super('Este pedido está a nombre de Consumidor final, que no tiene cuenta donde dejarlo fiado. Cóbralo en la puerta para entregarlo.');
  }
}

export class RutaNoEncontradaException extends ErrorDeDespacho {
  readonly code = 'RUTA_NO_ENCONTRADA';

  constructor(rutaId: string) {
    super(`No encontramos esa ruta. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/**
 * Un renglón del pedido sin precio y sin producto del catálogo de donde sacarlo.
 * Antes pasaba y la boleta del reparto salía con ese renglón a $0.
 */
export class ProductoApagadoEnElLocalDelPedidoException extends ErrorDeDespacho {
  readonly code = 'PRODUCTO_APAGADO_EN_ESTE_LOCAL';

  constructor(readonly nombre: string) {
    super(`${nombre} no se vende en este local. Si quieres venderlo acá, préndelo en su ficha, en Productos.`);
  }
}

export class RenglonSinPrecioException extends ErrorDeDespacho {
  readonly code = 'RENGLON_SIN_PRECIO';

  constructor(readonly descripcion: string) {
    super(
      `"${descripcion}" no tiene precio: escribe cuánto se cobra, o elígelo de tus productos para que tome el precio de lista.`,
    );
  }
}

