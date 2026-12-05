import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza inventario. */
export abstract class ErrorDeInventario extends ErrorDeNegocio {}

// ---------- Dominio ----------

export class AjusteSinCambioException extends ErrorDeInventario {
  readonly code = 'AJUSTE_SIN_CAMBIO';

  constructor(cantidad: number) {
    super(`El stock ya estaba en ${cantidad}: quedó igual, no había nada que corregir.`);
  }
}

export class CantidadMovimientoInvalidaException extends ErrorDeInventario {
  readonly code = 'CANTIDAD_MOVIMIENTO_INVALIDA';

  constructor(cantidad: unknown) {
    super(
      typeof cantidad === 'number' && Number.isFinite(cantidad)
        ? `Escribiste ${cantidad}: la cantidad tiene que ser mayor que cero. Si no llegó ni salió nada, no hace falta anotarlo.`
        : 'Falta la cantidad: escribe cuántas unidades (o cuántos kilos) son, mayor que cero.',
    );
  }
}

export class CantidadStockInvalidaException extends ErrorDeInventario {
  readonly code = 'CANTIDAD_STOCK_INVALIDA';

  constructor(cantidad: unknown) {
    super(
      typeof cantidad === 'number' && Number.isFinite(cantidad)
        ? `Escribiste ${cantidad}: lo que hay no puede ser negativo. Si no queda nada, escribe 0.`
        : 'Falta la cantidad: escribe cuántas unidades (o cuántos kilos) hay, 0 si no queda nada.',
    );
  }
}

export class MotivoMovimientoInvalidoException extends ErrorDeInventario {
  readonly code = 'MOTIVO_MOVIMIENTO_INVALIDO';

  constructor(codigo: unknown) {
    super(`Motivo de movimiento inválido: "${String(codigo)}"`);
  }
}

export class StockInsuficienteException extends ErrorDeInventario {
  readonly code = 'STOCK_INSUFICIENTE';

  constructor(
    readonly productoId: string,
    readonly disponible: number,
    readonly solicitado: number,
  ) {
    super(
      disponible < 0
        ? // EL STOCK YA ESTABA MINTIENDO. Un saldo negativo no es "falta poco":
          // es que lo anotado no calza con la bodega, y anotar encima la pérdida
          // solo empuja el número más abajo. Lo que resuelve el día es contar.
          //
          // Y SE CUENTA SUMANDO LO PERDIDO, no solo lo que quedó en la repisa:
          // si corrige con lo que quedó y después anota la pérdida, la pérdida
          // se descuenta dos veces y el stock queda una unidad más abajo de lo
          // que hay. Corrigiendo con lo de antes de la pérdida, el segundo paso
          // deja el número justo y la plata perdida aparece en la merma.
          `El stock de ese producto quedó en ${disponible}, así que no cuadra con lo que tienes. ` +
            'Cuenta lo que hay, súmale lo que se perdió y corrige el stock desde Stock; ' +
            'después anota la pérdida.'
        : `No alcanza: el sistema tiene ${disponible} y estás sacando ${solicitado}. ` +
            'Si el número no calza con lo que hay, cuenta y corrige el stock desde Stock.',
    );
  }
}

export class StockMinimoInvalidoException extends ErrorDeInventario {
  readonly code = 'STOCK_MINIMO_INVALIDO';

  constructor(stockMinimo: unknown) {
    super(
      `Stock mínimo inválido: "${String(stockMinimo)}" (debe ser un número finito mayor o igual a 0; 0 desactiva la alerta)`,
    );
  }
}

export class TipoMovimientoInvalidoException extends ErrorDeInventario {
  readonly code = 'TIPO_MOVIMIENTO_INVALIDO';

  constructor(codigo: unknown) {
    super(`Tipo de movimiento inválido: "${String(codigo)}" (se espera entrada, salida o ajuste)`);
  }
}


// ---------- Aplicación ----------

/** La fecha del conteo no sirve: sin ella no se puede saber qué se vendió después. */
export class MomentoDelConteoInvalidoException extends ErrorDeInventario {
  readonly code = 'MOMENTO_DEL_CONTEO_INVALIDO';

  constructor(readonly motivo: 'sin-fecha' | 'futuro' | 'muy-antiguo') {
    super(
      motivo === 'muy-antiguo'
        ? 'Ese conteo tiene más de 7 días: desde entonces el stock se movió demasiado para corregirlo. Vuelve a contar y guarda el mismo día.'
        : motivo === 'futuro'
          ? 'La hora del conteo quedó en el futuro: revisa la hora de este aparato y vuelve a guardar.'
          : 'Falta la hora del conteo: vuelve a abrir Contar inventario y guarda de nuevo.',
    );
  }
}

export class StockNoEncontradoException extends ErrorDeInventario {
  readonly code = 'STOCK_NO_ENCONTRADO';

  /** Queda a mano para el log del servidor; el mensaje que se lee no lo trae. */
  constructor(readonly productoId: string) {
    super(
      'Ese producto todavía no lleva existencias. Ábrele la ficha desde Stock y vuelve a intentarlo.',
    );
  }
}

/**
 * Abrir una ficha de stock para un producto que no está en el catálogo de ESTE
 * negocio (revisión del 28-11-2026). Con un id ajeno, la ficha quedaba abierta
 * y las consultas que la cruzan con el catálogo mostraban el nombre y el costo
 * del producto de otro negocio.
 */
export class ProductoDelStockNoEncontradoException extends ErrorDeInventario {
  readonly code = 'PRODUCTO_NO_ENCONTRADO';

  constructor(readonly productoId: string) {
    super('Ese producto no está en tu catálogo: créalo en Productos y su ficha de stock se abre sola.');
  }
}

/** Hay a lo más un StockProducto por producto (invariante entre agregados). */
export class StockYaAbiertoException extends ErrorDeInventario {
  readonly code = 'STOCK_YA_ABIERTO';

  constructor(readonly productoId: string) {
    super('Ese producto ya lleva existencias: mira su ficha en Stock.');
  }
}

export class ProductoSinFichaDeStockException extends ErrorDeInventario {
  readonly code = 'PRODUCTO_SIN_FICHA_DE_STOCK';

  constructor(productoId: string) {
    super(
      'Este producto lo arma la cocina, así que no lleva existencias propias: lo que baja son sus ' +
        'insumos, por la receta. Si lo compras hecho y lo guardas, sácale la marca "lo arma la cocina" ' +
        'en su ficha y el stock se abre solo.',
    );
  }
}

// ---------- Traspaso entre locales ----------

export class TraspasoNoEncontradoException extends ErrorDeInventario {
  readonly code = 'TRASPASO_NO_ENCONTRADO';

  constructor() {
    super('No encontramos ese traspaso. Vuelve a abrir Stock, Traspasos, y búscalo en la lista.');
  }
}

export class TraspasoMismoLocalException extends ErrorDeInventario {
  readonly code = 'TRASPASO_MISMO_LOCAL';

  constructor() {
    super('El local de destino es el mismo de donde sale: elige otro local para mandar la mercadería.');
  }
}

export class TraspasoSinLineasException extends ErrorDeInventario {
  readonly code = 'TRASPASO_SIN_LINEAS';

  constructor() {
    super('El traspaso no lleva ningún producto: agrega al menos uno con su cantidad.');
  }
}

export class TraspasoProductoRepetidoException extends ErrorDeInventario {
  readonly code = 'TRASPASO_PRODUCTO_REPETIDO';

  constructor(descripcion: string) {
    super(`${descripcion} está dos veces en el traspaso: déjalo una sola vez con la cantidad total.`);
  }
}

export class TraspasoLocalNoDisponibleException extends ErrorDeInventario {
  readonly code = 'TRASPASO_LOCAL_NO_DISPONIBLE';

  constructor(cual: 'origen' | 'destino') {
    super(
      cual === 'origen'
        ? 'El local de donde sale la mercadería no está abierto en tu negocio: elige uno de tus locales.'
        : 'El local de destino no está abierto en tu negocio: elige uno de tus locales.',
    );
  }
}

export class TraspasoProductoDesconocidoException extends ErrorDeInventario {
  readonly code = 'TRASPASO_PRODUCTO_DESCONOCIDO';

  constructor() {
    super('Uno de los productos ya no existe en tu catálogo: sácalo del traspaso y vuelve a intentarlo.');
  }
}

/**
 * Quien no es administrador solo mueve los traspasos de SU local: envía o
 * anula el que sale de ahí, recibe el que llega ahí.
 */
export class TraspasoDeOtroLocalException extends ErrorDeInventario {
  readonly code = 'TRASPASO_DE_OTRO_LOCAL';

  constructor(accion: 'enviar' | 'recibir' | 'anular' | 'crear', local: string | null) {
    const donde = local ? `de ${local}` : 'de ese local';
    super(
      accion === 'recibir'
        ? `Este traspaso lo recibe alguien ${donde}, o un administrador.`
        : `Este traspaso sale ${local ? `de ${local}` : 'de otro local'}: lo ${accion === 'anular' ? 'anula' : accion === 'crear' ? 'arma' : 'envía'} alguien de ahí, o un administrador.`,
    );
  }
}

export class TraspasoEnOtroEstadoException extends ErrorDeInventario {
  readonly code = 'TRASPASO_EN_OTRO_ESTADO';

  constructor(accion: 'enviar' | 'recibir' | 'anular', estado: string) {
    const como: Record<string, string> = {
      borrador: 'todavía no sale',
      enviado: 'ya salió y está en camino',
      recibido: 'ya se recibió',
      recibido_con_diferencias: 'ya se recibió',
      anulado: 'está anulado',
    };
    const queHacer: Record<typeof accion, string> = {
      enviar: 'Mira su estado en la lista de traspasos.',
      recibir: 'Para recibirlo primero lo tienen que enviar desde el otro local.',
      anular:
        'Lo que ya se recibió no se anula: si hay que devolver mercadería, arma un traspaso de vuelta.',
    };
    super(`Este traspaso ${como[estado] ?? estado}. ${queHacer[accion]}`);
  }
}

export class TraspasoCantidadRecibidaInvalidaException extends ErrorDeInventario {
  readonly code = 'TRASPASO_CANTIDAD_RECIBIDA_INVALIDA';

  constructor(descripcion: string, enviada: number) {
    super(
      `De ${descripcion} se mandaron ${enviada}: lo recibido va de 0 a ${enviada}. ` +
        'Si llegó de más, recíbelo completo y corrige con un conteo.',
    );
  }
}

export class TraspasoSinStockException extends ErrorDeInventario {
  readonly code = 'TRASPASO_SIN_STOCK';

  constructor(descripcion: string, local: string | null, disponible: number, solicitado: number) {
    super(
      `No alcanza ${descripcion} en ${local ?? 'el local de origen'}: el sistema tiene ${disponible} y quieres mandar ${solicitado}. ` +
        'Baja la cantidad, o cuenta lo que hay y corrige el stock antes de enviar.',
    );
  }
}

export class TraspasoSinFichaEnOrigenException extends ErrorDeInventario {
  readonly code = 'TRASPASO_SIN_FICHA_EN_ORIGEN';

  constructor(descripcion: string, local: string | null) {
    super(
      `${descripcion} no lleva existencias en ${local ?? 'el local de origen'}: no hay de dónde sacarlo. ` +
        'Sácalo del traspaso, o ábrele la ficha en Stock.',
    );
  }
}

/**
 * Una entrada o salida a mano con un motivo que solo escribe el sistema (la
 * venta anulada, la receta, el conteo...). Ver `domain/movimiento-a-mano.ts`.
 */
export class MotivoNoEsAManoException extends ErrorDeInventario {
  readonly code = 'MOTIVO_NO_ES_A_MANO';

  constructor(readonly motivo: string, tipo: 'entrada' | 'salida') {
    super(
      tipo === 'entrada'
        ? 'Ese motivo no se anota a mano: lo que llega se anota como compra, reposición, stock inicial, corrección o producción.'
        : 'Ese motivo no se anota a mano: lo que sale se anota como merma o como corrección.',
    );
  }
}

/** Las entradas y salidas a mano no pueden fingir un traspaso: ese motivo lo escribe solo el traspaso. */
export class MotivoSoloDelTraspasoException extends ErrorDeInventario {
  readonly code = 'MOTIVO_SOLO_DEL_TRASPASO';

  constructor() {
    super('Para mandar mercadería a otro local usa Stock, Traspasos: así sale de un local y entra en el otro.');
  }
}

/**
 * LA MISMA CLAVE DEL FORMULARIO CON OTRO CONTENIDO (re-auditoría del 19-10).
 * La clave sirve para que el doble toque no arme dos traspasos; si llega con
 * otros productos u otras cantidades, ya no es el mismo intento. Antes se
 * devolvía el borrador viejo como si nada, y se enviaba lo que no era.
 */
export class TraspasoClaveRepetidaException extends ErrorDeInventario {
  readonly code = 'TRASPASO_CLAVE_REPETIDA';

  constructor(numero: number) {
    super(
      `Este formulario ya guardó el traspaso N° ${numero} con otros productos o cantidades. ` +
        'Ciérralo y vuelve a armar el traspaso; el N° ' +
        `${numero} queda en la lista sin enviar, y si no sirve, anúlalo.`,
    );
  }
}

/**
 * ANULAR LO QUE YA SALIÓ PIDE LA CLAVE DE UN ADMINISTRADOR (re-auditoría del
 * 19-10): la mercadería vuelve al stock del origen aunque ya esté en la
 * camioneta, y eso, sin control, es la forma de hacer desaparecer mercadería.
 */
export class TraspasoAnularPideClaveException extends ErrorDeInventario {
  readonly code = 'TRASPASO_ANULAR_PIDE_CLAVE';

  constructor() {
    super(
      'Este traspaso ya salió: para anularlo y devolver la mercadería al stock hace falta la clave de un administrador.',
    );
  }
}

/** La clave de administrador que se tipeó no es de ningún administrador activo. */
export class ClaveDeAdminIncorrectaException extends ErrorDeInventario {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('La clave no es de un administrador del negocio. Pídele a uno que la escriba de nuevo.');
  }
}

/** El motivo de juntar dos fichas lo escribe solo eso. */
export class MotivoSoloAlJuntarException extends ErrorDeInventario {
  readonly code = 'MOTIVO_SOLO_AL_JUNTAR';

  constructor() {
    super('Ese movimiento lo anota el sistema al juntar dos productos en uno. Para corregir el stock usa Recontar.');
  }
}

/** Prender o apagar un producto en un local que no es un local abierto del negocio (24-10-2026). */
export class LocalParaVenderNoDisponibleException extends ErrorDeInventario {
  readonly code = 'LOCAL_NO_DISPONIBLE';

  constructor() {
    super('Ese local no está abierto en tu negocio. Elige uno de la lista.');
  }
}

/**
 * La horneada sin su clave de carga (29-11-2026): sin ella, dos envíos iguales
 * podían quedar anotados dos veces, con los insumos descontados dos veces.
 */
export class ProduccionSinClaveDeCargaException extends ErrorDeInventario {
  readonly code = 'PRODUCCION_SIN_CLAVE';

  constructor() {
    super('La horneada llegó sin su clave de carga y no se anotó. Recarga la pantalla de Producción y vuelve a anotarla.');
  }
}
