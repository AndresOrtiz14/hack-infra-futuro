import { ErrorDeNegocio } from '@shared/error-de-negocio';

export abstract class ErrorDePagos extends ErrorDeNegocio {
}

export class ProveedorPosDesconocidoException extends ErrorDePagos {
  readonly code = 'PROVEEDOR_POS_DESCONOCIDO';

  constructor(clave: string) {
    super(`'${clave}' no corresponde a ninguna marca de máquina de tarjetas que se pueda conectar`);
  }
}

export class EstadoIntentoPosInvalidoException extends ErrorDePagos {
  readonly code = 'ESTADO_INTENTO_POS_INVALIDO';

  constructor(codigo: string) {
    super(`El código '${codigo}' no corresponde a ningún estado de un cobro con la máquina`);
  }
}

export class MontoCobroPosInvalidoException extends ErrorDePagos {
  readonly code = 'MONTO_COBRO_POS_INVALIDO';

  constructor(pesos: number) {
    super(`El monto a mandar a la máquina tiene que ser mayor que $0 (llegó ${pesos})`);
  }
}

export class MedioPagoPosInvalidoException extends ErrorDePagos {
  readonly code = 'MEDIO_PAGO_POS_INVALIDO';

  constructor(valor: string) {
    super(`La máquina solo cobra con 'credito' o 'debito' (llegó '${valor}')`);
  }
}

export class TransicionIntentoPosInvalidaException extends ErrorDePagos {
  readonly code = 'TRANSICION_INTENTO_POS_INVALIDA';

  constructor(desde: string, hacia: string) {
    super(`Un cobro '${desde}' no puede pasar a '${hacia}'`);
  }
}

export class TerminalPosNoEncontradaException extends ErrorDePagos {
  readonly code = 'TERMINAL_POS_NO_ENCONTRADA';

  constructor(_terminalId: string) {
    super('No encontramos esa máquina. Puede que se haya borrado o que la pantalla esté desactualizada.');
  }
}

export class TerminalPosInactivaException extends ErrorDePagos {
  readonly code = 'TERMINAL_POS_INACTIVA';

  constructor(nombre: string) {
    super(`La máquina '${nombre}' está apagada en HiGestio: reactívala antes de mandarle cobros`);
  }
}

export class TerminalSinCredencialException extends ErrorDePagos {
  readonly code = 'TERMINAL_SIN_CREDENCIAL';

  constructor(nombre: string) {
    super(`La máquina '${nombre}' no tiene conectada la cuenta de su proveedor`);
  }
}

export class IntentoCobroPosNoEncontradoException extends ErrorDePagos {
  readonly code = 'INTENTO_COBRO_POS_NO_ENCONTRADO';

  constructor(_intentoId: string) {
    super('No encontramos ese cobro. Puede que se haya borrado o que la pantalla esté desactualizada.');
  }
}

/**
 * M0-RF3: la venta ya tiene un cobro en la máquina que todavía no termina.
 *
 * `datosParaLaPantalla.intentoId` viaja en la respuesta HTTP: con él la
 * pantalla retoma el cobro que ya está andando en vez de mandar otro.
 */
export class YaHayUnCobroEnCursoException extends ErrorDePagos {
  readonly code = 'YA_HAY_UN_COBRO_EN_CURSO';
  readonly datosParaLaPantalla: { intentoId: string };

  constructor(intentoId: string) {
    super('Esta venta ya tiene un cobro andando en la máquina. Espera a que termine o cancélalo antes de mandar otro.');
    this.datosParaLaPantalla = { intentoId };
  }
}

/** La venta ya se pagó con la máquina: otro cobro sería cobrarle dos veces al cliente. */
export class VentaYaCobradaException extends ErrorDePagos {
  readonly code = 'VENTA_YA_COBRADA';
  readonly datosParaLaPantalla: { intentoId: string };

  constructor(intentoId: string) {
    super('Esta venta ya se pagó con la máquina. No se puede volver a cobrar.');
    this.datosParaLaPantalla = { intentoId };
  }
}

/** Un reintento con el id de otro cobro: la pantalla mezcló dos cobros distintos. */
export class IdDeCobroEnUsoException extends ErrorDePagos {
  readonly code = 'ID_DE_COBRO_EN_USO';

  constructor(_intentoId: string) {
    super('Ese identificador ya es de otro cobro. Actualiza la pantalla y vuelve a intentar.');
  }
}

export class VentaDelCobroNoEncontradaException extends ErrorDePagos {
  readonly code = 'VENTA_NO_ENCONTRADA';

  constructor(_ventaId: string) {
    super('No encontramos la venta que se quiere cobrar. Puede que se haya borrado o que la pantalla esté desactualizada.');
  }
}

/** El monto sale de la venta en borrador: una venta emitida o anulada ya no se cobra con la máquina. */
export class VentaNoEstaEnBorradorException extends ErrorDePagos {
  readonly code = 'VENTA_NO_ESTA_EN_BORRADOR';

  constructor(estado: string) {
    super(`La venta ya no está abierta (está ${estado}), así que no se puede mandar a la máquina.`);
  }
}

export class VentaDeOtroLocalException extends ErrorDePagos {
  readonly code = 'VENTA_DE_OTRO_LOCAL';

  constructor() {
    super('La venta es de otro local. Cóbrala desde el local donde se hizo.');
  }
}

export class MaquinaDeOtroLocalException extends ErrorDePagos {
  readonly code = 'MAQUINA_DE_OTRO_LOCAL';

  constructor(nombre: string) {
    super(`La máquina '${nombre}' es de otro local. Elige la máquina de este local.`);
  }
}

/**
 * §13.3: el cobro ya llegó a la máquina, y desde HiGestio ya no se puede
 * sacar de ahí. Se cancela en la máquina; cuando la máquina lo informe, el
 * cobro queda cancelado solo.
 */
export class CancelarEnLaMaquinaException extends ErrorDePagos {
  readonly code = 'CANCELAR_EN_LA_MAQUINA';

  constructor() {
    super('El cobro ya está en la máquina. Cancélalo en la máquina y la pantalla se va a actualizar sola.');
  }
}

export class CobroPosYaResueltoException extends ErrorDePagos {
  readonly code = 'COBRO_POS_YA_RESUELTO';

  constructor(estado: string) {
    super(`Este cobro ya terminó (${estado}), así que no se puede cancelar.`);
  }
}

/**
 * M0-RF4: otro pedido cambió el cobro entre que este lo leyó y lo quiso
 * guardar. Los casos de uso lo resuelven releyendo; si llega a la pantalla,
 * basta con actualizarla.
 */
export class IntentoCobroPosModificadoException extends ErrorDePagos {
  readonly code = 'COBRO_POS_MODIFICADO';

  constructor(_intentoId: string) {
    super('Otra pantalla actualizó este cobro recién. Actualiza la pantalla para ver cómo quedó.');
  }
}

/**
 * El proveedor dijo que NO tomó el cobro (credencial mala, máquina ocupada,
 * serie que no conoce): ahí no hay plata en juego y el intento queda
 * rechazado. Cualquier otro error del envío (sin red, se pasó el tiempo, el
 * proveedor caído) es "no sé" y deja el intento `sin_respuesta`.
 *
 * `motivo` va escrito para la persona: nunca el texto crudo del proveedor.
 */
export class ProveedorRechazoElEnvioException extends ErrorDePagos {
  readonly code: string = 'PROVEEDOR_RECHAZO_EL_ENVIO';

  constructor(readonly motivo: string) {
    super(motivo);
  }
}

/**
 * LA MÁQUINA TIENE UN COBRO ANTERIOR ENCOLADO y no acepta uno nuevo
 * (`409 already_queued_order_on_terminal` de Mercado Pago). Es un rechazo del
 * envío como cualquier otro —no hay plata en juego—, pero con su propio código,
 * porque lo que hay que hacer es distinto: no se reintenta, se libera la
 * máquina.
 *
 * Toda una noche de pruebas se perdió así: el cobro rebotaba con "Mercado Pago
 * no aceptó el cobro", que manda a revisar la cuenta y la credencial cuando lo
 * único que pasaba era que había una orden vieja esperando en la pantalla del
 * aparato.
 */
export class MaquinaConCobroEncoladoException extends ProveedorRechazoElEnvioException {
  override readonly code = 'MAQUINA_CON_COBRO_ENCOLADO';

  constructor() {
    super('La máquina tiene un cobro pendiente en su pantalla. Cancélalo ahí y vuelve a intentar.');
  }
}

/** M0-RF7: el proveedor no devuelve por API; la devolución se hace en la máquina. */
export class DevolverEnLaMaquinaException extends ErrorDePagos {
  readonly code = 'DEVOLVER_EN_LA_MAQUINA';

  constructor(explicacion: string) {
    super(explicacion);
  }
}

/**
 * La máquina aprobó el cobro, pero la venta no se pudo completar por una regla
 * del negocio (una factura sin los datos del cliente, una venta anulada en el
 * medio, un medio sin cuenta configurada). La plata ya se cobró: el intento no
 * se pierde, queda a la vista con este motivo para que alguien lo resuelva.
 */
export class VentaDelCobroNoSePudoCompletarException extends ErrorDePagos {
  readonly code = 'VENTA_DEL_COBRO_NO_SE_PUDO_COMPLETAR';

  constructor(
    readonly motivo: string,
    /** El error de ventas o tesorería que lo impidió, para el log. */
    causa?: unknown,
  ) {
    super(motivo);
    this.cause = causa;
  }
}

// ---------------------------------------------------------------------------
// Conexiones con el proveedor (M2): la cuenta del negocio en Mercado Pago o TUU
// ---------------------------------------------------------------------------

export class EstadoConexionPosInvalidoException extends ErrorDePagos {
  readonly code = 'ESTADO_CONEXION_POS_INVALIDO';

  constructor(codigo: string) {
    super(`El código '${codigo}' no corresponde a ningún estado de conexión con un proveedor de máquinas`);
  }
}

export class ConexionPosNoEncontradaException extends ErrorDePagos {
  readonly code = 'CONEXION_POS_NO_ENCONTRADA';

  constructor() {
    super('No encontramos esa conexión. Puede que se haya desconectado o que la pantalla esté desactualizada.');
  }
}

/**
 * Lo que pegó el dueño no puede ser una credencial (vacío, con espacios en
 * medio, larguísimo). `donde` es de dónde copiarla de nuevo, que cambia por
 * proveedor: el Espacio de trabajo de TUU, las Credenciales de producción de
 * Mercado Pago.
 *
 * El `code` sigue siendo `API_KEY_MAL_FORMADA` aunque la clase se llame de otra
 * forma: el código es contrato con el front y no se toca.
 */
export class CredencialPegadaMalFormadaException extends ErrorDePagos {
  readonly code = 'API_KEY_MAL_FORMADA';

  constructor(donde: string) {
    super(`La llave de la máquina no se ve completa. Cópiala de nuevo desde ${donde}, sin espacios.`);
  }
}

export class ProveedorNoSeConectaAsiException extends ErrorDePagos {
  readonly code = 'PROVEEDOR_NO_SE_CONECTA_ASI';

  constructor(proveedor: string, forma: string) {
    super(`${proveedor} no se conecta ${forma}.`);
  }
}

export class ProveedorNoDisponibleException extends ErrorDePagos {
  readonly code = 'PROVEEDOR_NO_DISPONIBLE';

  constructor(proveedor: string) {
    super(`Conectar ${proveedor} todavía no está disponible en HiGestio.`);
  }
}

export class ConexionSinRenovacionException extends ErrorDePagos {
  readonly code = 'CONEXION_SIN_RENOVACION';

  constructor(proveedor: string) {
    super(`La conexión con ${proveedor} no se renueva sola: vuelve a conectarla desde Configuración, en Máquinas.`);
  }
}

/** La conexión existe pero no sirve para cobrar. El mensaje dice qué hacer. */
export class ConexionNoDisponibleException extends ErrorDePagos {
  readonly code = 'CONEXION_NO_DISPONIBLE';

  constructor(proveedor: string, estado: string, motivo: string | null) {
    super(ConexionNoDisponibleException.mensaje(proveedor, estado, motivo));
  }

  private static mensaje(proveedor: string, estado: string, motivo: string | null): string {
    if (estado === 'desconectada') {
      return `Esa cuenta de ${proveedor} está desconectada. Vuelve a conectarla para usar sus máquinas.`;
    }
    if (estado === 'vencida') {
      return `La conexión con ${proveedor} venció. Vuelve a conectarla desde Configuración, en Máquinas.`;
    }
    const detalle = motivo !== null ? ` ${motivo}` : '';
    return `${proveedor} ya no acepta la conexión.${detalle} Vuelve a conectarla desde Configuración, en Máquinas.`;
  }
}

/**
 * Dos cambios a la misma conexión al mismo tiempo (una renovación y un
 * "desconectar"): el segundo no pisa al primero.
 */
export class ConexionModificadaEnParaleloException extends ErrorDePagos {
  readonly code = 'CONEXION_MODIFICADA_EN_PARALELO';

  constructor() {
    super('La conexión cambió mientras la guardábamos. Actualiza la pantalla e intenta de nuevo.');
  }
}

export class OrigenNoPermitidoException extends ErrorDePagos {
  readonly code = 'ORIGEN_NO_PERMITIDO';

  constructor() {
    super(
      'No podemos volver a esta página después de conectar. Entra a HiGestio desde tu dirección de siempre e intenta de nuevo.',
    );
  }
}

/**
 * Lo lanza un adaptador cuando el proveedor dice que la credencial no vale
 * (401, o un refresh token ya usado). El caso de uso la usa para marcar la
 * conexión; si llega a la pantalla, el mensaje igual sirve.
 */
export class CredencialRechazadaException extends ErrorDePagos {
  readonly code = 'CREDENCIAL_RECHAZADA';

  constructor(
    proveedor: string,
    /** `true` si ya no hay forma de renovarla: el permiso venció o se revocó. */
    readonly definitiva: boolean,
    mensaje?: string,
  ) {
    super(mensaje ?? `${proveedor} rechazó la conexión. Vuelve a conectarla desde Configuración, en Máquinas.`);
  }
}

export class ProveedorPosNoRespondeException extends ErrorDePagos {
  readonly code = 'PROVEEDOR_POS_NO_RESPONDE';

  constructor(proveedor: string) {
    super(`${proveedor} no respondió. Intenta de nuevo en un rato.`);
  }
}

/** El proveedor contestó, pero con algo que no se puede hacer. El mensaje ya viene traducido. */
export class ProveedorPosRechazoLaOperacionException extends ErrorDePagos {
  readonly code = 'PROVEEDOR_POS_RECHAZO_LA_OPERACION';

  constructor(mensaje: string) {
    super(mensaje);
  }
}

export class NoSePuedeListarException extends ErrorDePagos {
  readonly code = 'NO_SE_PUEDE_LISTAR';

  constructor(proveedor: string) {
    super(
      `${proveedor} no deja ver tus máquinas desde HiGestio: escribe la serie que está en la etiqueta de atrás de la máquina.`,
    );
  }
}

export class NoSePuedeCambiarElModoException extends ErrorDePagos {
  readonly code = 'NO_SE_PUEDE_CAMBIAR_EL_MODO';

  constructor(proveedor: string) {
    super(`En ${proveedor} el modo integrado se activa desde tu Espacio de trabajo y en la misma máquina.`);
  }
}

export class MaquinaNoEncontradaEnElProveedorException extends ErrorDePagos {
  readonly code = 'MAQUINA_NO_ENCONTRADA_EN_EL_PROVEEDOR';

  constructor(proveedor: string) {
    super(`No encontramos esa máquina en tu cuenta de ${proveedor}. Revisa que esté asociada a la misma cuenta.`);
  }
}

export class MaquinaYaConectadaException extends ErrorDePagos {
  readonly code = 'MAQUINA_YA_CONECTADA';

  constructor(nombre: string | null) {
    super(
      nombre !== null
        ? `Esa máquina ya está conectada como '${nombre}'.`
        : 'Esa máquina ya está conectada.',
    );
  }
}

export class LocalDeLaMaquinaNoEncontradoException extends ErrorDePagos {
  readonly code = 'LOCAL_NO_ENCONTRADO';

  constructor() {
    super('No encontramos ese local. Puede que se haya cerrado o que la pantalla esté desactualizada.');
  }
}

export class NombreDeMaquinaVacioException extends ErrorDePagos {
  readonly code = 'NOMBRE_DE_MAQUINA_VACIO';

  constructor() {
    super('Ponle un nombre a la máquina, como "Caja 1", para que el cajero sepa cuál es.');
  }
}

/**
 * LA CONSTANCIA DE UN COBRO POR EL AGENTE NO SIRVE (29-10-2026): la firma no
 * calza con la llave del agente del local, o no es de este cobro. Es lo que
 * impide que una pantalla diga "aprobado" sin que lo haya dicho la máquina.
 */
export class ConstanciaDelAgenteInvalidaException extends ErrorDePagos {
  readonly code = 'CONSTANCIA_DEL_AGENTE_INVALIDA';

  constructor(detalle: string) {
    super(
      `No se pudo confirmar el pago con la máquina: ${detalle}. Revisa la máquina antes de cobrar de nuevo.`,
    );
  }
}

/** El local no tiene registrado el agente que firma los cobros: hay que emparejar el computador de la caja. */
export class AgenteSinLlaveDeCobrosException extends ErrorDePagos {
  readonly code = 'AGENTE_SIN_LLAVE_DE_COBROS';

  constructor() {
    super(
      'El computador de la caja de este local no está registrado para cobrar con la máquina. Un administrador tiene que emparejarlo en Configuración, Máquinas.',
    );
  }
}

/** La llave que mandó la pantalla al emparejar no es una llave del agente. */
export class LlaveDeCobrosInvalidaException extends ErrorDePagos {
  readonly code = 'LLAVE_DE_COBROS_INVALIDA';

  constructor() {
    super(
      'El agente de este computador no entregó una llave de cobros válida. Actualiza el agente y vuelve a emparejarlo.',
    );
  }
}

/** La máquina dice haber cobrado otro monto que el del cobro. La plata se movió: lo revisa una persona. */
export class MontoDistintoEnLaMaquinaException extends ErrorDePagos {
  readonly code = 'MONTO_DISTINTO_EN_LA_MAQUINA';

  constructor(cobrado: number, pedido: number) {
    super(
      `La máquina dice que cobró $${cobrado.toLocaleString('es-CL')} y se le pidió $${pedido.toLocaleString('es-CL')}. Revisa el comprobante de la máquina antes de seguir.`,
    );
  }
}

/** Getnet se agrega con su IP en el wifi del local y Transbank con su puerto en el computador (29-10-2026). */
export class DireccionDeLaMaquinaInvalidaException extends ErrorDePagos {
  readonly code = 'DIRECCION_DE_LA_MAQUINA_INVALIDA';

  constructor(porCable = false) {
    super(
      porCable
        ? 'Elige el puerto de la máquina en el computador, como COM3. Aparece al conectar el cable, en la lista de puertos.'
        : 'Escribe la IP de la máquina en el wifi del local, como 192.168.1.50. Aparece en la máquina, en la configuración de red.',
    );
  }
}
