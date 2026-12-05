import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { Money } from '@shared/domain/value-objects/money.vo';
import { fechaEnPalabras } from '@shared/domain/dia-chileno';

/** Base de todo lo que lanza tesorería. */
export abstract class ErrorDeTesoreria extends ErrorDeNegocio {}

// ---------- Cuentas ----------

export class CuentaNoEncontradaException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa cuenta. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/** RN-01: el nombre de la cuenta es obligatorio. */
export class NombreCuentaVacioException extends ErrorDeTesoreria {
  readonly code = 'NOMBRE_CUENTA_VACIO';

  constructor() {
    super('El nombre de la cuenta no puede estar vacío');
  }
}

/** El código de tipo de cuenta no es caja, banco ni billetera_digital. */
export class TipoCuentaInvalidoException extends ErrorDeTesoreria {
  readonly code = 'TIPO_CUENTA_INVALIDO';

  constructor(codigo: string) {
    super(`Tipo de cuenta inválido: '${codigo}' (se esperaba caja, banco o billetera_digital)`);
  }
}

/** Solo una cuenta de tipo caja puede ser la caja principal del mostrador. */
export class CuentaNoEsCajaException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_NO_ES_CAJA';

  constructor(nombre: string, tipo: string) {
    // `tipo` llega como código (`billetera_digital`): la persona lee palabras.
    super(`"${nombre}" es una cuenta de tipo ${tipo.replace(/_/g, ' ')}: la principal del mostrador tiene que ser una caja`);
  }
}

/**
 * EL TURNO SE ABRE EN UNA CAJA (auditoría del front del 12-11, S17).
 *
 * Abrir contando sobre "Máquina de tarjetas por cobrar" le reescribía el saldo
 * a lo contado (de $100.000 a $0) y dejaba al local con un turno abierto en una
 * cuenta que no es un cajón: la caja de verdad ya no se podía abrir.
 */
export class TurnoFueraDeUnaCajaException extends ErrorDeTesoreria {
  readonly code = 'TURNO_FUERA_DE_UNA_CAJA';

  constructor(nombre: string) {
    super(`"${nombre}" no es una caja: el turno se abre en la caja donde se cuenta el efectivo`);
  }
}

/**
 * EL REDONDEO DEL EFECTIVO SOLO VA AL CAJÓN.
 *
 * Existe porque no hay monedas de $1 ni de $5, y eso pasa únicamente con la
 * plata que está en el cajón. Anotárselo al banco no explicaría ningún
 * descuadre, y dejaba que el que solo tiene Ventas le moviera cinco pesos a una
 * cuenta que no es la suya.
 */
export class RedondeoFueraDelCajonException extends ErrorDeTesoreria {
  readonly code = 'REDONDEO_FUERA_DEL_CAJON';

  constructor(nombre: string) {
    super(`"${nombre}" no es una caja: el redondeo del efectivo solo se anota en el cajón`);
  }
}

/**
 * UN REDONDEO POR VENTA COBRADA EN EFECTIVO (auditoría del 12-11). La
 * referencia tiene que ser `redondeo:{id de la venta}` y esa venta, cobrada en
 * efectivo: con una referencia inventada por vez, el cajero se llevaba $5 por
 * llamada sin que el cuadre lo viera.
 */
export class RedondeoSinVentaEnEfectivoException extends ErrorDeTesoreria {
  readonly code = 'REDONDEO_SIN_VENTA_EN_EFECTIVO';

  constructor() {
    super('Ese redondeo no es de una venta cobrada en efectivo: se anota uno por venta, al cobrarla');
  }
}

/** RN-05: una cuenta desactivada no admite movimientos nuevos. */
export class CuentaInactivaException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_INACTIVA';

  constructor(nombre: string) {
    super(`La cuenta '${nombre}' está inactiva y no admite movimientos`);
  }
}

/** RN-06: solo se puede desactivar una cuenta con saldo cero. */
export class CuentaConSaldoException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_CON_SALDO';

  constructor(nombre: string, saldo: Money) {
    super(`No se puede desactivar la cuenta '${nombre}': tiene saldo ${saldo.toString()}`);
  }
}

/**
 * Una caja con el TURNO ABIERTO no se saca de la operación.
 *
 * Es la regla que faltaba y que dejó a un cliente real sin poder abrir ni
 * cerrar caja durante once días: la caja se desactivó con su turno vivo, y
 * como desde C2 el local admite UN turno abierto, ese turno fantasma bloqueó
 * todas las aperturas siguientes. Peor: la cuenta desactivada ya no aparece en
 * la lista, así que el turno tampoco se podía cerrar desde ninguna pantalla.
 *
 * El saldo en $0 no alcanza como resguardo: un turno abierto sobre un cajón
 * vacío bloquea igual.
 */
export class CuentaConTurnoAbiertoException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_CON_TURNO_ABIERTO';

  constructor(nombre: string, desde: Date) {
    super(
      `La caja «${nombre}» tiene el turno abierto desde el ${fechaEnPalabras(desde)}. ` +
        'Ciérralo antes de sacarla: si se va con el turno abierto, el local no puede volver a abrir caja.',
    );
  }
}

/**
 * Una caja que es DESTINO de un medio de pago no se apaga.
 *
 * Es la verificación inversa que faltó el 23-08 en donclaudiominimarket:
 * se desactivó la caja que seguía configurada como destino del efectivo, nada
 * lo impidió, y 15 cobros por $53.391 quedaron "pagados" sin que la plata
 * entrara a ninguna caja — con el buzón reintentando contra la cuenta apagada.
 * Guardar el mapa ya validaba "la cuenta tiene que estar activa"; este es el
 * otro lado: desactivar (o eliminar) falla nombrando el medio y el local, para
 * que el dueño sepa exactamente qué reconfigurar antes de apagarla.
 */
export class CuentaEsDestinoDeMedioException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_ES_DESTINO_DE_MEDIO';

  constructor(nombre: string, usos: Array<{ medio: string; local: string | null }>) {
    const donde = usos
      .map((u) => `${nombreDelMedio(u.medio)} de ${u.local ? `la sucursal ${u.local}` : 'todo el negocio'}`)
      .join(', ');
    super(
      `La caja «${nombre}» recibe ${donde}. Cambia ese destino en Caja → Cuentas antes de sacarla: ` +
        'si se apaga igual, cada cobro por ese medio queda "pagado" sin entrar a ninguna caja.',
    );
  }
}

export class TopeDelCajonInvalidoException extends ErrorDeTesoreria {
  readonly code = 'TOPE_DEL_CAJON_INVALIDO';

  constructor(cual: string) {
    super(`El ${cual} no puede ser negativo`);
  }
}

// ---------- Movimientos de cuenta ----------

/** RN-03: todo movimiento de cuenta debe llevar un concepto que lo explique. */
export class ConceptoMovimientoVacioException extends ErrorDeTesoreria {
  readonly code = 'CONCEPTO_MOVIMIENTO_VACIO';

  constructor() {
    super('El concepto del movimiento de cuenta no puede estar vacío');
  }
}

/** RN-03: un movimiento con delta $0 no mueve nada; es un bug del llamador. */
export class MovimientoNuloException extends ErrorDeTesoreria {
  readonly code = 'MOVIMIENTO_NULO';

  constructor() {
    super('El movimiento de cuenta debe tener un monto distinto de cero');
  }
}

/** El código de medio de pago no es efectivo, transferencia, debito, credito ni cheque. */
export class MedioPagoInvalidoException extends ErrorDeTesoreria {
  readonly code = 'MEDIO_PAGO_INVALIDO';

  constructor(codigo: string) {
    super(
      `Medio de pago inválido: '${codigo}' (se esperaba efectivo, transferencia, debito, credito o cheque)`,
    );
  }
}

/** El mapa medio → cuenta que se quiere guardar rompe una regla (RN1 de C1). */
export class DestinoPorMedioInvalidoException extends ErrorDeTesoreria {
  readonly code = 'DESTINO_POR_MEDIO_INVALIDO';

  constructor(detalle: string) {
    super(detalle);
  }
}

/**
 * Un cobro llegó con un medio que no tiene cuenta destino configurada en este
 * local, y el sistema NO adivina: mandarlo a la caja de efectivo "por defecto"
 * es exactamente lo que dejaba el saldo del cajón mezclado con la plata de la
 * tarjeta. Falla ruidoso y dice qué hacer.
 */
export class MedioSinCuentaConfiguradaException extends ErrorDeTesoreria {
  readonly code = 'MEDIO_SIN_CUENTA_CONFIGURADA';

  constructor(medio: string) {
    super(
      `Configura a qué cuenta va ${nombreDelMedio(medio)} en Caja → Cuentas antes de cobrar por ese medio.`,
    );
  }
}

function nombreDelMedio(codigo: string): string {
  const nombres: Record<string, string> = {
    efectivo: 'el efectivo',
    debito: 'la tarjeta de débito',
    credito: 'la tarjeta de crédito',
    transferencia: 'la transferencia',
    cheque: 'el cheque',
  };
  return nombres[codigo] ?? `el medio ${codigo}`;
}

// ---------- Cuenta corriente ----------

export class CuentaCorrienteNoEncontradaException extends ErrorDeTesoreria {
  readonly code = 'CUENTA_CORRIENTE_NO_ENCONTRADA';

  constructor(clienteId: string) {
    super('Este cliente todavía no tiene fiado anotado.');
  }
}

/** El pago de fiado que se quiere anular no está en la cuenta del cliente. */
export class PagoDeFiadoNoEncontradoException extends ErrorDeTesoreria {
  readonly code = 'PAGO_DE_FIADO_NO_ENCONTRADO';

  constructor() {
    super('No encontramos ese pago en la cuenta del cliente. Puede que la pantalla esté desactualizada.');
  }
}

/**
 * Lo que no se anula desde Fiado: una nota de crédito o la anulación de una
 * venta se deshacen por su lado, no como un pago.
 */
export class PagoDeFiadoNoSeAnulaAquiException extends ErrorDeTesoreria {
  readonly code = 'PAGO_DE_FIADO_NO_SE_ANULA_AQUI';

  constructor(mensaje = 'Ese movimiento no es un pago anotado en Fiado: se deshace desde donde se hizo.') {
    super(mensaje);
  }
}

/** Un movimiento de cuenta corriente (cargo o abono) debe ser mayor que cero. */
export class MontoMovimientoCtaCteInvalidoException extends ErrorDeTesoreria {
  readonly code = 'MONTO_MOVIMIENTO_CTA_CTE_INVALIDO';

  constructor(monto: Money) {
    super(`El monto tiene que ser mayor que $0 (pusiste ${monto.toString()}).`);
  }
}

/** Todo movimiento de cuenta corriente debe referenciar al documento que lo originó. */
export class ReferenciaMovimientoVaciaException extends ErrorDeTesoreria {
  readonly code = 'REFERENCIA_MOVIMIENTO_VACIA';

  constructor() {
    super('El movimiento de cuenta corriente requiere una referenciaId no vacía');
  }
}

/** El código de origen no es venta, nc, nd, cobro ni anulacion. */
export class OrigenMovimientoCtaCteInvalidoException extends ErrorDeTesoreria {
  readonly code = 'ORIGEN_MOVIMIENTO_CTA_CTE_INVALIDO';

  constructor(codigo: string) {
    super(`Origen de movimiento inválido: '${codigo}' (se esperaba venta, nc, nd, cobro o anulacion)`);
  }
}

/** El código de tipo de movimiento no es 'cargo' ni 'abono'. */
export class TipoMovimientoCtaCteInvalidoException extends ErrorDeTesoreria {
  readonly code = 'TIPO_MOVIMIENTO_CTA_CTE_INVALIDO';

  constructor(codigo: string) {
    super(`Tipo de movimiento de cuenta corriente inválido: '${codigo}' (se esperaba cargo o abono)`);
  }
}

// ---------- Caja (turnos y cierres) ----------

export class CajaYaAbiertaException extends ErrorDeTesoreria {
  readonly code = 'CAJA_YA_ABIERTA';

  /**
   * Dos motivos, un código: la misma cuenta ya tiene caja abierta, o (C2) el
   * local ya tiene un turno abierto sobre otra cuenta. `turnoAbiertoId` queda
   * para el log y los tests; la pantalla NO lo necesita, porque llega al mismo
   * turno preguntando por el del local (`GET /cierre-caja/abierta` sin cuenta).
   *
   * EL MENSAJE NOMBRA LA CAJA Y EL MOMENTO, no el uuid del cierre. Decirle a
   * un comerciante "ya hay un turno abierto (cierre b9de0afa-0ce8-4e2d…)" es
   * dejarlo sin nada que hacer: ese id no está escrito en ninguna pantalla, no
   * lo puede buscar y no le dice cuál de sus cajas quedó abierta. Con el nombre
   * y el día sabe exactamente adónde ir.
   */
  constructor(
    readonly turnoAbiertoId: string,
    cuentaNombre: string,
    desde: Date,
  ) {
    super(
      `Ya hay un turno abierto en la caja «${cuentaNombre}», desde el ${fechaEnPalabras(desde)}. ` +
        'Ciérralo antes de abrir otro.',
    );
  }
}

export class CierreCajaNoEncontradoException extends ErrorDeTesoreria {
  readonly code = 'CIERRE_CAJA_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese cierre de caja. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/** El código de estado de cierre de caja no es abierto ni cerrado. */
export class EstadoCierreCajaInvalidoException extends ErrorDeTesoreria {
  readonly code = 'ESTADO_CIERRE_CAJA_INVALIDO';

  constructor(codigo: string) {
    super(`Estado de cierre de caja inválido: '${codigo}' (se esperaba abierto o cerrado)`);
  }
}

/** RN-16: un cierre de caja cerrado es inmutable; no puede cerrarse de nuevo. */
export class CierreYaCerradoException extends ErrorDeTesoreria {
  readonly code = 'CIERRE_YA_CERRADO';

  constructor(fechaIso: string) {
    super(`El cierre de caja del ${fechaIso} ya está cerrado y es inmutable`);
  }
}

/**
 * EL CIERRE CON VENTAS DEL TURNO SIN COBRO (revisión del día completo, 02-12).
 * La pantalla ya no dejaba cerrar con ellas (hallazgos K y 1.2), pero el
 * servidor sí: por la API o desde una pantalla vieja se cerraba igual. Si se
 * cobraron, el dinero está en el cajón y sobra; si alguien se lo llevó, el
 * cierre cuadra y nadie se entera.
 *
 * Viaja con cuántas son y por cuánto, y con si quien cerraba puede cerrar
 * igual (un administrador, con `cerrarConVentasSinCobro: true`).
 */
export class HayVentasSinCobroException extends ErrorDeTesoreria {
  readonly code = 'HAY_VENTAS_SIN_COBRO';
  readonly datosParaLaPantalla: { cantidad: number; pendiente: number; puedeCerrarIgual: boolean };

  constructor(cantidad: number, pendiente: number, puedeCerrarIgual: boolean) {
    const cuantas = cantidad === 1 ? 'Hay una venta' : `Hay ${cantidad} ventas`;
    super(
      `${cuantas} de este turno sin cobro, por ${Money.desdePesos(pendiente).toString()}. ` +
        'Cóbralas o anúlalas antes de cerrar la caja.' +
        (puedeCerrarIgual ? '' : ' Si hay que cerrar igual, lo puede hacer un administrador.'),
    );
    this.datosParaLaPantalla = { cantidad, pendiente, puedeCerrarIgual };
  }
}

/** C5-RN2: solo se reabre un cierre CERRADO y vigente; un reemplazado o uno abierto, no. */
export class CierreNoReabribleException extends ErrorDeTesoreria {
  readonly code = 'CIERRE_NO_REABRIBLE';

  constructor(cierreId: string, estado: string) {
    super(
      estado === 'reemplazado'
        ? `Ese cierre ya fue reabierto y reemplazado: reabre el cierre vigente, no este (${cierreId})`
        : `Solo se puede reabrir un cierre cerrado; este está ${estado} (${cierreId})`,
    );
  }
}

/**
 * El detalle del turno ABIERTO (los cobros de tarjeta uno por uno) es lo que
 * debería haber: el cajero cuenta a ciegas y lo ve recién al cerrar.
 */
export class DetalleDelTurnoAbiertoException extends ErrorDeTesoreria {
  readonly code = 'DETALLE_DE_TURNO_ABIERTO';

  constructor() {
    super('El detalle de la caja se ve cuando la cierres. Mientras está abierta, cuenta la plata y el cierre de la máquina.');
  }
}

/**
 * Solo se reabre el ÚLTIMO cierre de cada caja (no del local: con dos cajas,
 * el cierre de una no traba a la otra).
 *
 * El turno reabierto se cuenta desde su apertura hasta ahora. Reabrir el del
 * martes con el miércoles ya cerrado sumaba en ese turno las ventas y los
 * movimientos del miércoles, que ya habían quedado contados en su propio
 * cierre: el arqueo salía con plata que nadie podía tener en el cajón.
 */
export class CierreNoEsElUltimoException extends ErrorDeTesoreria {
  readonly code = 'CIERRE_NO_ES_EL_ULTIMO';

  constructor(diaDelUltimo: string) {
    super(
      `Solo se puede reabrir el último cierre de esta caja (el del ${diaDelUltimo}). ` +
        'Los de antes ya quedaron contados en los turnos que vinieron después.',
    );
  }
}

/**
 * Reabrir exige saber EN QUÉ LOCAL nace el turno nuevo.
 *
 * Un turno con `sucursal_id` NULL es invisible para el índice único por local,
 * así que puede convivir con otro turno abierto del mismo local: dos cajas
 * abiertas donde solo cabe una. Pasaba al reabrir, desde el consolidado, un
 * cierre legado (anterior a que la apertura estampara el local) cuya caja
 * tampoco lo tiene. La salida es entrar al local y reabrir desde ahí, no dejar
 * que el turno nazca sin dueño.
 */
export class CierreSinLocalException extends ErrorDeTesoreria {
  readonly code = 'CIERRE_SIN_LOCAL';

  constructor(cierreId: string) {
    super(
      'Ese cierre es de antes de que los turnos guardaran el local, y su caja tampoco lo tiene. ' +
        'Entra al local donde está esa caja y reábrelo desde ahí.',
    );
  }
}

/**
 * P4: otra pantalla escribió este turno entre que se leyó y se quiso guardar.
 *
 * Es el `affected === 0` del UPDATE condicional por versión (el mismo patrón
 * que `ComandaModificadaException` en el salón). El que lo recibe tiene que
 * refrescar y decidir sobre el estado nuevo — jamás se pisa lo que el otro
 * acaba de grabar, porque un cierre es un documento y un documento emitido no
 * se reedita. Los casos de uso lo traducen a algo más específico cuando pueden
 * (por ejemplo, "ese turno ya se cerró").
 */
export class CierreModificadoException extends ErrorDeTesoreria {
  readonly code = 'CIERRE_MODIFICADO';

  constructor(cierreId: string) {
    super(
      'Otra persona modificó este turno mientras lo tenías en pantalla. ' +
        'Actualiza la pantalla y revisa cómo quedó antes de volver a intentar.',
    );
  }
}

export class BilletajeInvalidoException extends ErrorDeTesoreria {
  readonly code = 'BILLETAJE_INVALIDO';

  constructor(detalle: string) {
    super(`Revisa el conteo de billetes: ${detalle}.`);
  }
}

/** RN-17: cobros, egresos y ventas del día son magnitudes — no pueden ser negativas. */
export class ResumenCierreInvalidoException extends ErrorDeTesoreria {
  readonly code = 'RESUMEN_CIERRE_INVALIDO';

  constructor(campo: string, valor: Money) {
    super(`El resumen de cierre es inválido: '${campo}' no puede ser negativo (recibido: ${valor.toString()})`);
  }
}

/** C5-RN1: sin motivo no hay rastro, y el rastro es el punto. */
export class MotivoObligatorioException extends ErrorDeTesoreria {
  readonly code = 'MOTIVO_OBLIGATORIO';

  constructor(accion: string) {
    super(`Escribe el motivo para ${accion}: sin motivo no queda rastro de por qué se hizo`);
  }
}

/**
 * La clave de confirmación no es la del usuario de la sesión.
 *
 * El código NO matchea los patrones de 401 del filtro a propósito: la sesión
 * está bien, lo que está mal es un dato del formulario. Con 401 el cliente
 * cierra la sesión, y equivocarse al tipear la clave te echaría del sistema.
 */
/**
 * EL PAGO DEL FIADO ES MAYOR QUE LA DEUDA (auditoría del 03-11-2026): se
 * vuelve a mandar con `aceptaSaldoAFavor` si de verdad le queda a favor.
 */
export class PagoMayorQueLaDeudaException extends ErrorDeTesoreria {
  readonly code = 'PAGO_MAYOR_QUE_LA_DEUDA';
  readonly datosParaLaPantalla: { monto: number; deuda: number; aFavor: number };

  constructor(monto: number, deuda: number) {
    const debe = Math.max(0, deuda);
    const aFavor = monto - debe;
    super(
      debe === 0
        ? `No debe nada: los ${conPuntos(monto)} le quedarían a favor. Revisa el monto; si está bien, confírmalo.`
        : `Paga ${conPuntos(monto)} y debe ${conPuntos(debe)}: le quedarían ${conPuntos(aFavor)} a favor. Revisa el monto; si está bien, confírmalo.`,
    );
    this.datosParaLaPantalla = { monto, deuda: debe, aFavor };
  }
}

/** $1.234.567, con el punto de miles chileno. */
function conPuntos(pesos: number): string {
  return `$${String(Math.round(pesos)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export class ClaveIncorrectaException extends ErrorDeTesoreria {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    // La clave que se pide es la de un administrador (clave de supervisor), no
    // la de quien tiene la sesión: el mensaje viejo mandaba al cajero a
    // escribir la suya.
    super('Esa no es una clave de administrador. Pídele a quien administra que la escriba');
  }
}

/**
 * EL MISMO PAGO, OTRO MONTO (24-10-2026): se perdió la respuesta, se cambió
 * el monto y se volvió a apretar. El primero ya había salido del cajón: antes
 * el reintento contestaba como si hubiera salido el monto nuevo.
 */
export class GastoYaAnotadoConOtroMontoException extends ErrorDeTesoreria {
  readonly code = 'GASTO_YA_ANOTADO_CON_OTRO_MONTO';

  constructor(monto: number) {
    super(
      `Ese pago ya se anotó por $${monto.toLocaleString('es-CL')} y salió del cajón. Si es otro gasto, cierra esta ventana y anótalo de nuevo.`,
    );
  }
}

/** El retiro del cajón no se puede hacer así (sin turno, sin plata, sin monto). 422. */
export class RetiroInvalidoException extends ErrorDeTesoreria {
  readonly code = 'RETIRO_INVALIDO';

  constructor(motivo: string) {
    super(motivo);
  }
}

/** No se puede devolver esa garantía de cascos (#31): la cantidad, el producto o la caja. */
export class DevolucionDeGarantiaInvalidaException extends ErrorDeTesoreria {
  readonly code = 'DEVOLUCION_DE_GARANTIA_INVALIDA';

  constructor(motivo: string) {
    super(motivo);
  }
}

/**
 * No se puede levantar esa plata. El mensaje va en el idioma del mostrador
 * porque lo lee el que está parado frente al cajón, no un programador.
 */
export class LevantadaInvalidaException extends ErrorDeTesoreria {
  readonly code = 'LEVANTADA_INVALIDA';

  constructor(motivo: string) {
    super(motivo);
  }
}

/** La foto pesa más de lo que se guarda: 413. */
export class FotoDeVoucherDemasiadoGrandeException extends ErrorDeTesoreria {
  readonly code = 'FOTO_DE_VOUCHER_DEMASIADO_GRANDE';

  constructor(bytes: number, maximo: number) {
    super(
      `La foto del voucher pesa ${Math.round(bytes / 1024)} KB y el máximo es ${Math.round(maximo / 1024)} KB. ` +
        'Sácala de nuevo o achícala antes de subirla.',
    );
  }
}

/** No es una imagen JPEG: 422. */
export class FotoDeVoucherNoEsJpegException extends ErrorDeTesoreria {
  readonly code = 'FOTO_DE_VOUCHER_NO_ES_JPEG';

  constructor() {
    super('La foto del voucher tiene que ser una imagen JPEG.');
  }
}

/**
 * La foto del voucher de un cierre ya cerrado no se cambia (#77 de la lista del
 * 29-11): era la prueba de lo que marcó la máquina ese día, y subir otra la
 * reemplazaba sin dejar la anterior.
 */
export class FotoDeVoucherYaGuardadaException extends ErrorDeTesoreria {
  readonly code = 'FOTO_DE_VOUCHER_YA_GUARDADA';

  constructor() {
    super('Este cierre ya está cerrado y tiene su foto del voucher: no se puede cambiar.');
  }
}

export class AbonoDeTarjetaInvalidoException extends ErrorDeTesoreria {
  readonly code = 'ABONO_DE_TARJETA_INVALIDO';

  constructor(motivo: string) {
    super(motivo);
  }
}

/**
 * Dos depósitos del banco no pueden cubrir los mismos días con el mismo medio:
 * cada uno concilia contra lo vendido en su período, así que la comisión de
 * esos días se anotaba dos veces.
 */
export class DepositoQueSePisaException extends ErrorDeTesoreria {
  readonly code = 'DEPOSITO_DE_TARJETA_SE_PISA';

  constructor(otro: { fecha: string; desde: string; hasta: string; medio: string }) {
    const dia = (iso: string) => iso.split('-').reverse().join('-');
    const medio = otro.medio === 'debito' ? ' de débito' : otro.medio === 'credito' ? ' de crédito' : '';
    super(
      `Esos días ya los cubre el depósito${medio} del ${dia(otro.fecha)} (del ${dia(otro.desde)} al ${dia(otro.hasta)}). ` +
        'Si los anotas de nuevo, la comisión se cuenta dos veces. Revisa los días, o si este depósito es de otros días, cámbialos.',
    );
  }
}

// ---------- Cobros e imputaciones ----------

export class CobroNoEncontradoException extends ErrorDeTesoreria {
  readonly code = 'COBRO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese cobro. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/** El código de estado de cobro no es borrador, pagado ni anulado. */
export class EstadoCobroInvalidoException extends ErrorDeTesoreria {
  readonly code = 'ESTADO_COBRO_INVALIDO';

  constructor(codigo: string) {
    super(`Estado de cobro inválido: '${codigo}' (se esperaba borrador, pagado o anulado)`);
  }
}

/** RN-10: las imputaciones solo se tocan mientras el cobro está en borrador. */
export class CobroNoModificableException extends ErrorDeTesoreria {
  readonly code = 'COBRO_NO_MODIFICABLE';

  constructor(estadoActual: string) {
    super(`El cobro no admite cambios en sus imputaciones (estado actual: ${estadoActual})`);
  }
}

/** RN-11: un cobro no puede pagarse sin al menos una imputación. */
export class CobroSinImputacionesException extends ErrorDeTesoreria {
  readonly code = 'COBRO_SIN_IMPUTACIONES';

  constructor() {
    super('El cobro debe tener al menos una imputación para poder pagarse');
  }
}

/** RN-12: solo un cobro en borrador puede pagarse. */
export class CobroYaPagadoException extends ErrorDeTesoreria {
  readonly code = 'COBRO_YA_PAGADO';

  constructor(estadoActual: string) {
    super(`El cobro no puede pagarse: ya pasó por el pago (estado actual: ${estadoActual})`);
  }
}

/** RN-12: solo un cobro pagado puede anularse (la anulación es la reversa del pago). */
/**
 * El reintento de un cobro que, entre medio, ALGUIEN ANULÓ.
 *
 * El contrato de la clave de idempotencia es "la segunda llamada devuelve la
 * primera", y se cumplía al pie de la letra: devolvía `{id, total}` con un 200
 * aunque ese cobro estuviera anulado y la plata revertida. La pantalla del
 * cajero daba el cobro por hecho. "Anulado" no puede viajar disfrazado de
 * cobro exitoso: si el supervisor lo anuló por algo, el cajero tiene que
 * enterarse ahí mismo y decidir si lo registra de nuevo.
 */
export class CobroAnuladoException extends ErrorDeTesoreria {
  readonly code = 'COBRO_ANULADO';

  constructor(cobroId: string) {
    super(
      'Ese cobro se anuló desde otra pantalla, así que no quedó registrado. ' +
        'Revisa con quien lo anuló y, si corresponde, regístralo de nuevo.',
    );
  }
}

/**
 * LA CLAVE YA ES DE OTRO COBRO (12-11-2026).
 *
 * La clave de intento dice "esto es lo mismo que ya mandé". Si llega con otra
 * venta u otro monto, no es un reintento: es la pantalla que se quedó con una
 * clave vieja (por ejemplo, tocar "Vaciar" mientras cobraba). Antes se
 * contestaba con el cobro viejo como si fuera éxito y la plata de la venta
 * nueva no entraba a ninguna caja.
 */
/**
 * EL COBRO ES DE UNA VENTA DEL CLIENTE (revisión del 28-11): una venta que no
 * existe, o que es de otro cliente, no se cobra. El mismo mensaje para los dos
 * casos, para no contar qué ventas existen.
 */
export class VentaDelCobroNoEncontradaException extends ErrorDeTesoreria {
  readonly code = 'VENTA_DEL_COBRO_NO_ENCONTRADA';

  constructor() {
    super('No encontramos esa venta para este cliente. Revisa que sea la venta que estás cobrando.');
  }
}

export class ClaveDeCobroDeOtraVentaException extends ErrorDeTesoreria {
  readonly code = 'CLAVE_DE_COBRO_DE_OTRA_VENTA';

  constructor() {
    super(
      'Este cobro no quedó registrado: la pantalla mandó los datos de un cobro anterior. ' +
        'Vuelve a cobrar la venta desde Ventas o desde el aviso de cobros pendientes.',
    );
  }
}

export class CobroNoAnulableException extends ErrorDeTesoreria {
  readonly code = 'COBRO_NO_ANULABLE';

  constructor(estadoActual: string) {
    super(`Solo un cobro pagado puede anularse (estado actual: ${estadoActual})`);
  }
}

/** RN-08: una misma venta no puede imputarse dos veces en el mismo cobro. */
export class ImputacionDuplicadaException extends ErrorDeTesoreria {
  readonly code = 'IMPUTACION_DUPLICADA';

  constructor(ventaId: string) {
    super(`Esa venta ya está imputada en este cobro`);
  }
}

/** RN-09: no se puede imputar a una venta más que su saldo pendiente. */
export class ImputacionExcedePendienteException extends ErrorDeTesoreria {
  readonly code = 'IMPUTACION_EXCEDE_PENDIENTE';

  constructor(ventaId: string, monto: Money, pendiente: Money) {
    super(
      `La imputación de ${monto.toString()} a la venta ${ventaId} excede su saldo pendiente de ${pendiente.toString()}`,
    );
  }
}

/** RN-07: el monto imputado a una venta debe ser mayor que cero. */
export class MontoImputacionInvalidoException extends ErrorDeTesoreria {
  readonly code = 'MONTO_IMPUTACION_INVALIDO';

  constructor(monto: Money) {
    super(`El monto tiene que ser mayor que $0 (pusiste ${monto.toString()}).`);
  }
}

// ---------- Categorías de caja ----------

export class CategoriaDuplicadaException extends ErrorDeTesoreria {
  readonly code = 'CATEGORIA_DUPLICADA';

  constructor(nombre: string) {
    super(`Ya existe una categoría llamada "${nombre}"`);
  }
}

export class CategoriaNoEncontradaException extends ErrorDeTesoreria {
  readonly code = 'CATEGORIA_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa categoría de caja. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

export class CategoriaPredefinidaException extends ErrorDeTesoreria {
  readonly code = 'CATEGORIA_PREDEFINIDA';

  constructor(nombre: string) {
    super(`"${nombre}" es una categoría del sistema y no se puede eliminar`);
  }
}

export class NombreCategoriaVacioException extends ErrorDeTesoreria {
  readonly code = 'NOMBRE_CATEGORIA_VACIO';

  constructor() {
    super('La categoría necesita un nombre');
  }
}

// ---------- Plata entre locales (24-10-2026) ----------

/** Llevar plata de un local a otro no se puede así (mismo local, el banco, sin monto). */
export class PlataEntreLocalesInvalidaException extends ErrorDeTesoreria {
  readonly code = 'PLATA_ENTRE_LOCALES_INVALIDA';

  constructor(motivo: string) {
    super(motivo);
  }
}

/** Sacar efectivo de un cajón para llevarlo a otro local pide la clave de un administrador. */
export class PlataEntreLocalesPideClaveException extends ErrorDeTesoreria {
  readonly code = 'PLATA_ENTRE_LOCALES_PIDE_CLAVE';

  constructor() {
    super('Para llevar plata de un local a otro hace falta la clave de un administrador.');
  }
}

// ---------- Ventas emitidas sin cobro (28-11-2026) ----------

/**
 * La venta no está entre las que esperan cobro: no es del local, ya se cobró
 * entera, tiene nota de crédito o no existe. 404 por el nombre del código.
 */
export class VentaSinCobroNoEncontradaException extends ErrorDeTesoreria {
  readonly code = 'VENTA_SIN_COBRO_NO_ENCONTRADA';

  constructor() {
    super('Esa venta ya no está esperando cobro. Puede que ya se haya cobrado o anulado desde otra pantalla.');
  }
}

/**
 * "Le pagué a la compañía" por más de lo que se le debe pide la clave de un
 * administrador (P9). Sin tope, con el permiso de recargas se sacaba de
 * cualquier cuenta el monto que fuera.
 */
export class PagoACompaniaPideClaveException extends ErrorDeTesoreria {
  readonly code = 'PAGO_A_COMPANIA_PIDE_CLAVE';

  constructor(nombre: string, debe: number) {
    super(
      `A ${nombre} se le deben $${Math.max(debe, 0).toLocaleString('es-CL')}. Para anotar un pago mayor hace falta la clave de un administrador.`,
    );
  }
}

/**
 * "Se cobró en su día" es para las ventas de un turno que ya se cerró. La del
 * turno abierto, si se cobró, tiene la plata en el cajón: se registra el cobro
 * para que el cierre la espere.
 */
export class VentaSinCobroDelTurnoAbiertoException extends ErrorDeTesoreria {
  readonly code = 'VENTA_SIN_COBRO_DEL_TURNO_ABIERTO';

  constructor() {
    super('Esta venta es del turno abierto: si se cobró, el dinero está en el cajón. Regístrale el cobro.');
  }
}
