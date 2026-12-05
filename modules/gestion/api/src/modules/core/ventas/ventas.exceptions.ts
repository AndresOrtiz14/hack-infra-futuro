import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { Money } from '@shared/domain/value-objects/money.vo';

// Nota importante: estas clases extienden ErrorDeVentas (que extiende ErrorDeNegocio), NO HttpException.
// La traducción a HTTP ocurre en el controlador, no acá. El dominio no sabe que existe HTTP.
export abstract class ErrorDeVentas extends ErrorDeNegocio {}

/** El estado interno, dicho como lo entiende una persona ("todavía en borrador"). */
export function describirEstado(estado: string): string {
  const nombres: Record<string, string> = {
    borrador: 'todavía en borrador',
    emitida: 'emitido pero todavía sin respuesta del SII',
    emitido: 'emitido pero todavía sin respuesta del SII',
    congelada: 'aceptado por el SII',
    congelado: 'aceptado por el SII',
    rechazada: 'rechazado por el SII',
    rechazado: 'rechazado por el SII',
    anulada: 'anulado',
    anulado: 'anulado',
  };
  return nombres[estado] ?? `en estado "${estado}"`;
}

export class ComprobanteNoEncontradoException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese comprobante (${id}). Puede que se haya borrado o que el enlace sea viejo.`);
  }
}

export class NotaCreditoNoEncontradaException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa nota de crédito. Puede que se haya borrado o que el enlace sea viejo.`);
  }
}

export class NotaDebitoNoEncontradaException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa nota de débito. Puede que se haya borrado o que el enlace sea viejo.`);
  }
}

export class CantidadInvalidaException extends ErrorDeVentas {
  readonly code = 'CANTIDAD_INVALIDA';

  /** `motivo` dice qué le falta cuando no es solo "mayor que 0" (el mínimo o los decimales). */
  constructor(cantidad: unknown, motivo = 'tiene que ser un número mayor que 0') {
    super(`La cantidad "${String(cantidad)}" no sirve: ${motivo}.`);
  }
}

export class ComprobanteCongeladoException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_CONGELADO';

  constructor(comprobanteId: string) {
    super(
      'Este documento ya lo aceptó el SII, así que no se puede anular ni cambiar. ' +
        'Para corregirlo, emite una nota de crédito (si devuelves) o de débito (si cobras de más).',
    );
  }
}

export class ComprobanteNoAnulableException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_ANULABLE';

  constructor(comprobanteId: string, estado: string) {
    super(
      `Este documento no se puede anular así: está ${describirEstado(estado)}. ` +
        'Solo se anula un borrador o uno rechazado; para uno emitido, haz una nota de crédito.',
    );
  }
}

export class ComprobanteNoClonableException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_CLONABLE';

  constructor(comprobanteId: string, estado: string) {
    super(
      `Este documento no se puede volver a emitir: está ${describirEstado(estado)}. Solo se reintenta uno rechazado.`,
    );
  }
}

export class ComprobanteNoEditableException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_EDITABLE';

  constructor(comprobanteId: string) {
    super('Este documento ya no se puede cambiar: solo un borrador admite cambios o emisión.');
  }
}

export class ComprobanteNoEmitidoException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_EMITIDO';

  constructor(comprobanteId: string, estado: string) {
    super(
      `Todavía no podemos hacer una nota sobre este documento: está ${describirEstado(estado)}. ` +
        'Las notas de crédito y de débito van sobre documentos emitidos y aceptados por el SII. ' +
        'Si el documento es de hoy, prueba en unos minutos; si sigue igual, revisa los folios en Configuración.'
    );
  }
}

export class ComprobanteEnBorradorException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_EN_BORRADOR';

  constructor(comprobanteId: string) {
    super(
      'Este documento todavía es un borrador: no hay nada que entregar. Emítelo primero.',
    );
  }
}

export class ComprobanteNoRechazableException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_RECHAZABLE';

  constructor(comprobanteId: string, estado: string) {
    super(
      `Este documento no se puede marcar como rechazado: está ${describirEstado(estado)} (solo uno emitido en espera del SII).`,
    );
  }
}

export class ComprobanteSinLineasException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_SIN_LINEAS';

  constructor(comprobanteId: string) {
    super('El documento no tiene ningún producto: agrega al menos uno para emitir.');
  }
}

/**
 * El SII acepta hasta 60 renglones (`Detalle`) en una factura, nota de
 * crédito o nota de débito (DTE_v10.xsd). Con el 61 rechaza el documento, y
 * el folio ya se gastó.
 */
export class DemasiadasLineasParaElSiiException extends ErrorDeVentas {
  readonly code = 'DEMASIADAS_LINEAS_PARA_EL_SII';

  constructor(documento: 'factura' | 'nota de crédito' | 'nota de débito', lineas: number, maximo: number) {
    super(
      documento === 'factura'
        ? `El SII acepta hasta ${maximo} productos por factura y esta tiene ${lineas}: divídela en dos ventas.`
        : `El SII acepta hasta ${maximo} productos por ${documento} y esta tiene ${lineas}: divídela en dos notas.`,
    );
  }
}

export class DescripcionVaciaException extends ErrorDeVentas {
  readonly code = 'DESCRIPCION_VACIA';

  constructor() {
    super('Cada renglón necesita una descripción: dice qué se vendió.');
  }
}

export class EstadoComprobanteInvalidoException extends ErrorDeVentas {
  readonly code = 'ESTADO_COMPROBANTE_INVALIDO';

  constructor(estadoCodigo: string) {
    super(`El estado del documento "${estadoCodigo}" no existe.`);
  }
}

export class FormaPagoInvalidaException extends ErrorDeVentas {
  readonly code = 'FORMA_PAGO_INVALIDA';

  constructor(valor: string) {
    super(`La forma de pago '${valor}' no es válida.`);
  }
}

export class LineaNoEncontradaException extends ErrorDeVentas {
  readonly code = 'LINEA_NO_ENCONTRADA';

  constructor(lineaId: string) {
    super('Ese renglón ya no está en el documento.');
  }
}

export class MotivoVacioException extends ErrorDeVentas {
  readonly code = 'MOTIVO_VACIO';

  constructor() {
    super('Escribe el motivo de la nota: es la razón comercial del ajuste y va al SII.');
  }
}

export class NotaCreditoCongeladaException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_CONGELADA';

  constructor(notaCreditoId: string) {
    super('Esta nota de crédito ya la aceptó el SII: no se anula ni se cambia.');
  }
}

/**
 * El negocio emite al SII y no le quedan folios de nota de crédito (61): la nota
 * no se emite, y con eso no sale plata ni vuelve mercadería.
 */
export class NotaCreditoSinFoliosException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_SIN_FOLIOS';

  constructor() {
    super(
      'No te quedan folios de nota de crédito para el SII, así que la devolución no se hizo. ' +
        'No devuelvas el dinero todavía: carga folios de nota de crédito en Configuración, pestaña SII, y vuelve a emitirla.',
    );
  }
}

export class NotaCreditoExcedeComprobanteException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_EXCEDE_COMPROBANTE';

  constructor(totalPropio: Money, yaAcreditado: Money, totalComprobanteOriginal: Money) {
    super(
      `La devolución se pasa del total de la venta: ${totalPropio.toString()} más ${yaAcreditado.toString()} ya devueltos ` +
        `es más que los ${totalComprobanteOriginal.toString()} de la venta.`,
    );
  }
}

export class NotaCreditoNoAnulableException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_NO_ANULABLE';

  constructor(notaCreditoId: string, estado: string) {
    super(
      `Esta nota de crédito no se puede anular: está ${describirEstado(estado)} (solo un borrador o una rechazada).`,
    );
  }
}

export class NotaCreditoNoClonableException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_NO_CLONABLE';

  constructor(notaCreditoId: string, estado: string) {
    super(
      `Esta nota de crédito no se puede volver a emitir: está ${describirEstado(estado)} (solo una rechazada).`,
    );
  }
}

/**
 * Una nota de crédito rechazada no se copia: al emitirse ya devolvió la plata y
 * la mercadería, y nada de eso se deshizo con el rechazo. La copia los devolvía
 * otra vez (S15 y #2, auditoría del 12-11). Lo que va es volver a mandar la
 * misma nota al SII.
 */
export class NotaCreditoRechazadaNoSeCopiaException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_RECHAZADA_NO_SE_COPIA';

  constructor() {
    super(
      'Esta nota de crédito ya devolvió el dinero y la mercadería, aunque el SII la rechazó: copiarla los devolvería otra vez. ' +
        'Pídele al administrador que vuelva a mandar la misma nota al SII.',
    );
  }
}

export class NotaCreditoNoEditableException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_NO_EDITABLE';

  constructor(notaCreditoId: string) {
    super('Esta nota de crédito ya no se puede cambiar: solo un borrador admite cambios o emisión.');
  }
}

export class NotaCreditoNoRechazableException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_NO_RECHAZABLE';

  constructor(notaCreditoId: string, estado: string) {
    super(
      `Esta nota de crédito no se puede marcar como rechazada: está ${describirEstado(estado)}.`,
    );
  }
}

export class NotaCreditoSinLineasException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_SIN_LINEAS';

  constructor(notaCreditoId: string) {
    super('La nota de crédito no tiene ningún renglón: agrega qué se devuelve antes de emitirla.');
  }
}

export class NotaDebitoCongeladaException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_CONGELADA';

  constructor(notaDebitoId: string) {
    super('Esta nota de débito ya la aceptó el SII: no se anula ni se cambia.');
  }
}

export class NotaDebitoNoAnulableException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_NO_ANULABLE';

  constructor(notaDebitoId: string, estado: string) {
    super(
      `Esta nota de débito no se puede anular: está ${describirEstado(estado)} (solo se anula una emitida).`,
    );
  }
}

export class NotaDebitoNoClonableException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_NO_CLONABLE';

  constructor(notaDebitoId: string, estado: string) {
    super(
      `Esta nota de débito no se puede volver a emitir: está ${describirEstado(estado)} (solo una rechazada).`,
    );
  }
}

export class NotaDebitoNoEditableException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_NO_EDITABLE';

  constructor(notaDebitoId: string) {
    super('Esta nota de débito ya no se puede cambiar: solo un borrador admite cambios o emisión.');
  }
}

export class NotaDebitoNoRechazableException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_NO_RECHAZABLE';

  constructor(notaDebitoId: string, estado: string) {
    super(
      `Esta nota de débito no se puede marcar como rechazada: está ${describirEstado(estado)}.`,
    );
  }
}

export class NotaDebitoSinLineasException extends ErrorDeVentas {
  readonly code = 'NOTA_DEBITO_SIN_LINEAS';

  constructor(notaDebitoId: string) {
    super('La nota de débito no tiene ningún renglón: agrega qué se cobra antes de emitirla.');
  }
}

export class NumeroDocumentoInvalidoException extends ErrorDeVentas {
  readonly code = 'NUMERO_DOCUMENTO_INVALIDO';

  constructor(correlativo: unknown) {
    super(`El número de documento "${String(correlativo)}" no sirve: tiene que ser un entero mayor que 0.`);
  }
}

export class PrecioUnitarioNegativoException extends ErrorDeVentas {
  readonly code = 'PRECIO_UNITARIO_NEGATIVO';

  constructor(pesos: number) {
    super(`El precio no puede ser negativo ($${pesos}).`);
  }
}

export class ReceptorInvalidoParaFacturaException extends ErrorDeVentas {
  readonly code = 'RECEPTOR_INVALIDO_PARA_FACTURA';

  /**
   * `falta` son los datos que el cliente no tiene ('giro', 'comuna'...). Sin
   * ellos el mensaje hablaba siempre de RUT y razón social, aunque lo que
   * faltara fuera otra cosa, y mandaba a revisar datos que ya estaban.
   */
  constructor(comprobanteId: string, falta: string[] = []) {
    super(mensajeDeFacturaIncompleta(falta));
  }
}

/**
 * EL RECHAZO, EN PALABRAS, con lo que hay que hacer para salir de ahí.
 *
 * SIN RUT no se manda a completar una ficha: o no se eligió un cliente, o el
 * elegido es el Consumidor Final, que no tiene datos que completar. Ahí lo que
 * corresponde es elegir otro cliente, que es lo que decía el mensaje de antes;
 * y nombrarle además la razón social, el giro, la dirección y la comuna es
 * ruido, porque sin RUT ninguno de esos se puede cargar.
 *
 * El verbo concuerda con cuántos datos faltan ("falta el giro", "faltan el giro
 * y la comuna") y la ficha se completa sin pronombre, que cambiaría de género
 * según el dato ("complétalo" el giro, "complétala" la razón social).
 */
/**
 * La razón social del cliente, limpia como la lee el SII (sin emojis ni
 * símbolos fuera de su tabla de letras), quedó vacía. El timbre de la factura
 * iría sin el nombre del receptor y el SII la rechazaría con el folio gastado.
 */
export class RazonSocialIlegibleParaElSiiException extends ErrorDeVentas {
  readonly code = 'RAZON_SOCIAL_ILEGIBLE_PARA_EL_SII';

  constructor(razonSocial: string) {
    super(
      `La razón social del cliente ("${razonSocial}") no tiene letras que el SII pueda leer: son emojis o símbolos. ` +
        'Corrígela en la ficha del cliente para emitir la factura.',
    );
  }
}

function mensajeDeFacturaIncompleta(falta: string[]): string {
  if (falta.length === 0) {
    return 'Una factura necesita un cliente con RUT y razón social: elige el cliente o cámbiala a boleta.';
  }
  if (falta.includes('RUT')) {
    return 'Para facturar hace falta un cliente con RUT: elige el cliente o cambia la venta a boleta.';
  }
  const verbo = falta.length === 1 ? 'falta' : 'faltan';
  return `Para facturar ${verbo} ${enPalabras(falta)} del cliente: completa su ficha o cambia la venta a boleta.`;
}

/** "el giro", "el giro y la comuna", "el RUT, el giro y la comuna". */
function enPalabras(partes: string[]): string {
  const con = partes.map((p) => (p === 'razón social' || p === 'dirección' || p === 'comuna' ? `la ${p}` : `el ${p}`));
  if (con.length === 1) return con[0];
  return `${con.slice(0, -1).join(', ')} y ${con[con.length - 1]}`;
}

export class BoletaAltoMontoRequiereReceptorException extends ErrorDeVentas {
  readonly code = 'BOLETA_ALTO_MONTO_REQUIERE_RECEPTOR';

  constructor(comprobanteId: string, totalPesos: number, umbralPesos: number) {
    super(
      `Esta boleta es por $${totalPesos.toLocaleString('es-CL')} y supera el ` +
        `umbral de $${umbralPesos.toLocaleString('es-CL')}: la Resolución Ex. SII N°44/2025 exige identificar al ` +
        'receptor real (razón social) en boletas electrónicas de monto alto, no basta el consumidor final ' +
        'genérico (RUT 66666666-6). Emita una factura o identifique al receptor con RUT y razón social antes de emitir.',
    );
  }
}

export class CodigoReferenciaSiiInvalidoException extends ErrorDeVentas {
  readonly code = 'CODIGO_REFERENCIA_SII_INVALIDO';
  constructor(valor: number) {
    super(`El código de referencia SII '${valor}' no es válido (solo 1, 2 o 3).`);
  }
}

export class TipoDocumentoVentaInvalidoException extends ErrorDeVentas {
  readonly code = 'TIPO_DOCUMENTO_VENTA_INVALIDO';

  constructor(codigo: unknown) {
    super(`El tipo de documento "${String(codigo)}" no existe: tiene que ser boleta o factura.`);
  }
}









export class FormaDevolucionInvalidaException extends ErrorDeVentas {
  readonly code = 'FORMA_DEVOLUCION_INVALIDA';

  constructor(valor: string) {
    super(`No entendimos cómo devolver el dinero ("${valor}"): elige efectivo, tarjeta o dejarlo a favor del cliente.`);
  }
}

/**
 * El casco no puede ser un producto del catálogo (12-11-2026): el renglón del
 * envase en garantía va sin IVA, así que un producto marcado así salía exento
 * ante el SII (auditoría del front, S40).
 */
export class EnvaseConProductoException extends ErrorDeVentas {
  readonly code = 'ENVASE_CON_PRODUCTO';

  constructor() {
    super('El renglón del envase en garantía no puede ser un producto del catálogo. Quítalo y agrega el producto aparte.');
  }
}

/**
 * La nota de crédito devuelve IVA a una tasa que la venta no cobró
 * (12-11-2026): en el libro de ventas, esa nota bajaba el IVA a pagar con
 * plata que nunca se declaró (auditoría del front, S43).
 */
export class NotaCreditoConOtroIvaException extends ErrorDeVentas {
  readonly code = 'NOTA_CREDITO_CON_OTRO_IVA';

  constructor(descripcion: string, conIva: boolean) {
    super(
      `El renglón "${descripcion}" ${conIva ? 'devuelve IVA' : 'va exento'}, pero en la venta original ${conIva ? 'se vendió exento' : 'llevaba IVA'}. La nota tiene que devolver con el mismo IVA de la venta.`,
    );
  }
}

export class DescuentoInvalidoException extends ErrorDeVentas {
  readonly code = 'DESCUENTO_INVALIDO';

  constructor(detalle: string) {
    super(`Revisa el descuento: ${detalle}.`);
  }
}

/**
 * Se quiso fiar por encima del tope que el negocio le puso a ese cliente.
 *
 * No es un error del sistema: es la conversación "ya me debes mucho" hecha a
 * tiempo. El dueño puede subirle el tope y fiarle igual, y esa queda como una
 * decisión suya en vez de un descuido.
 */
export class TopeDeFiadoSuperadoException extends ErrorDeVentas {
  readonly code = 'TOPE_DE_FIADO_SUPERADO';

  constructor(mensaje: string) {
    super(mensaje);
  }
}

/**
 * UNA VENTA A CRÉDITO AL CONSUMIDOR FINAL (#4 de la lista del 29-11-2026). La
 * pantalla no lo deja ("Fiar" sin cliente no hace nada), pero el servidor la
 * aceptaba: Consumidor final no tiene tope, así que siempre pasaba, y la deuda
 * quedaba en una cuenta que Fiado esconde. Mercadería que sale y plata que
 * nadie va a cobrar ni ver.
 */
export class FiarSinClienteException extends ErrorDeVentas {
  readonly code = 'FIADO_SIN_CLIENTE';

  constructor() {
    super('Para fiar, elige un cliente.');
  }
}

/**
 * UNA VENTA A CRÉDITO CON FIADO APAGADO (#79 de la lista del 29-11-2026).
 * Apagar el módulo solo escondía el botón: el servidor seguía fiando, y la
 * deuda quedaba donde el negocio ya no mira.
 */
export class FiadoApagadoException extends ErrorDeVentas {
  readonly code = 'FIADO_APAGADO';

  constructor(mensaje: string) {
    super(mensaje);
  }
}

/**
 * UNA VENTA A CRÉDITO DE QUIEN NO TIENE EL PERMISO DE FIADO (recorrido del día
 * completo, 02-12-2026). La pantalla le escondía el botón, pero por la API una
 * cajera sin Fiado fiaba igual, y después no podía cobrar esa deuda.
 */
export class FiadoNoOtorgadoException extends ErrorDeVentas {
  readonly code = 'FIADO_NO_OTORGADO';

  constructor() {
    super('No tienes el permiso de Fiado. Cobra con otro medio, o pídele a un administrador que te dé el permiso o que haga esta venta.');
  }
}

/** Se intentó vender por pack un producto que no tiene pack declarado. */
/**
 * El producto está apagado en este local (en su ficha, "en qué locales se
 * vende"). La pantalla no lo ofrecía, pero el servidor lo dejaba vender
 * (revisión del 24-10).
 */
export class ProductoApagadoEnEsteLocalException extends ErrorDeVentas {
  readonly code = 'PRODUCTO_APAGADO_EN_ESTE_LOCAL';

  constructor(nombre: string) {
    super(`${nombre} no se vende en este local. Si quieres venderlo acá, préndelo en su ficha, en Productos.`);
  }
}

export class MinimoDeVentaNoAlcanzadoException extends ErrorDeVentas {
  readonly code = 'MINIMO_DE_VENTA_NO_ALCANZADO';

  constructor(mensaje: string) {
    super(mensaje);
  }
}

export class ProductoSinUnidadAlternativaException extends ErrorDeVentas {
  readonly code = 'PRODUCTO_SIN_UNIDAD_ALTERNATIVA';

  constructor(productoId: string) {
    super(
      `El producto ${productoId} se vende de una sola forma. ` +
        'Carga la segunda unidad en su ficha para poder venderlo también así.',
    );
  }
}

export class ProductoSinPackException extends ErrorDeVentas {
  readonly code = 'PRODUCTO_SIN_PACK';

  constructor(productoId: string) {
    super(
      `El producto ${productoId} no tiene un pack de venta definido. ` +
        'Cárgalo en la ficha del producto para poder venderlo por caja.',
    );
  }
}

/** Se intentó vender con envase un producto que no tiene envase retornable. */
export class ProductoSinEnvaseException extends ErrorDeVentas {
  readonly code = 'PRODUCTO_SIN_ENVASE';

  constructor(productoId: string) {
    super(
      `El producto ${productoId} no tiene envase retornable. ` +
        'Cárgale el valor del envase en su ficha para poder venderlo así.',
    );
  }
}

/**
 * Se quiso emitir una nota parado en un local distinto del suyo. La nota es del
 * local donde se hizo la devolución: ahí vuelve el stock y de ahí sale la
 * plata. Emitirla desde otro dejaba la mercadería y el egreso en el local
 * equivocado.
 */
export class NotaDeOtroLocalException extends ErrorDeVentas {
  readonly code = 'NOTA_DE_OTRO_LOCAL';

  constructor() {
    super(
      'Esta nota se preparó en otro local. Cámbiate a ese local para emitirla, ' +
        'o descártala y hazla de nuevo en el local donde estás.',
    );
  }
}

/** Volver a mandar al SII solo se puede con una venta que el SII rechazó. */
export class ComprobanteNoReenviableException extends ErrorDeVentas {
  readonly code = 'COMPROBANTE_NO_REENVIABLE';

  constructor(_comprobanteId: string, estado: string) {
    super(
      `Esta venta no se puede volver a mandar al SII: está ${describirEstado(estado)}. ` +
        'Solo se vuelve a mandar una que el SII no aceptó.',
    );
  }
}

/**
 * MANDAR LO MISMO QUE EL SII YA RECHAZÓ, MÁS DE DOS VECES (decisión del 18-10).
 *
 * Cada envío gasta un folio, y mandar exactamente lo mismo casi siempre vuelve
 * con el mismo rechazo. Dos intentos cubren el caso en que el SII se equivocó
 * o estaba caído; después hay que corregir algo o anular.
 */
export class ReenviosSinCambiosAgotadosException extends ErrorDeVentas {
  readonly code = 'REENVIOS_SIN_CAMBIOS_AGOTADOS';

  constructor(_comprobanteId: string, maximo: number) {
    super(
      `Esta venta ya se mandó ${maximo} veces sin cambios y el SII la volvió a rechazar. ` +
        'Corrige los datos del cliente antes de mandarla de nuevo, o anula la venta.',
    );
  }
}

/** La venta no tiene documento ante el SII: no hay nada que volver a mandar. */
export class VentaSinDocumentoAnteElSiiException extends ErrorDeVentas {
  readonly code = 'VENTA_SIN_DOCUMENTO_ANTE_EL_SII';

  constructor(_comprobanteId: string) {
    super('Esta venta no tiene boleta ante el SII, así que no hay nada que volver a mandar.');
  }
}

/** El doble toque: otro "volver a mandar" de la misma venta llegó primero. */
export class VentaYaReenviadaException extends ErrorDeVentas {
  readonly code = 'VENTA_YA_REENVIADA';

  constructor(_comprobanteId: string) {
    super('Esta venta ya se volvió a mandar al SII. Cierra y vuelve a abrirla para ver en qué va.');
  }
}

/** Anular una venta que el SII rechazó devuelve la plata: hay que decir cómo (decisión del 18-10). */
export class FormaDeDevolucionRequeridaException extends ErrorDeVentas {
  readonly code = 'FORMA_DE_DEVOLUCION_REQUERIDA';

  constructor() {
    super('Elige cómo le devuelves la plata al cliente: en efectivo, a la tarjeta o como saldo a favor.');
  }
}

/**
 * La venta de la caja instalada es de hace demasiado (30-10-2026). Pasado un
 * mes, el turno en que cayó ya se arqueó y se cerró hace rato: meterla sola
 * movería un cierre que el dueño ya revisó. Se registra a mano, mirando.
 */
export class VentaDeLaCajaMuyAntiguaException extends ErrorDeVentas {
  readonly code = 'VENTA_DE_LA_CAJA_MUY_ANTIGUA';

  constructor(diasMaximos: number) {
    super(
      `Esta venta se hizo hace más de ${diasMaximos} días y ya no se puede subir desde la caja: ` +
        'el turno en que cayó ya se cerró. Si la venta es real, regístrala a mano en HiGestio.',
    );
  }
}

/** Lo que pagó el cliente no da lo que vale la venta: no se emite nada. */
export class PagosNoCuadranConLaVentaException extends ErrorDeVentas {
  readonly code = 'PAGOS_NO_CUADRAN_CON_LA_VENTA';

  constructor(sumaPagos: number, totalVenta: number) {
    super(
      `Los pagos suman $${sumaPagos.toLocaleString('es-CL')} y la venta es de ` +
        `$${totalVenta.toLocaleString('es-CL')}. No se emitió nada: revisa los montos y vuelve a mandarla.`,
    );
  }
}

/** La venta de la caja trae algo que no tiene sentido (un redondeo sin efectivo, una hora que no es hora). */
export class VentaDeLaCajaInvalidaException extends ErrorDeVentas {
  readonly code = 'VENTA_DE_LA_CAJA_INVALIDA';
}

/**
 * El folio con que la caja instalada imprimió la boleta no se puede usar en
 * esta venta (no es de esa caja, ya lo usó otra venta, o la venta tenía
 * otro). El mensaje dice cuál, para la persona que mira la caja.
 */
export class FolioDeLaCajaRechazadoException extends ErrorDeVentas {
  readonly code = 'FOLIO_DE_LA_CAJA_NO_VALE';
}

/** Sin cliente elegido y sin Consumidor Final en el negocio, la venta no tiene a nombre de quién quedar. */
export class SinConsumidorFinalException extends ErrorDeVentas {
  readonly code = 'SIN_CONSUMIDOR_FINAL';

  constructor() {
    super(
      'Tu negocio todavía no tiene el cliente Consumidor Final, así que esta venta no tiene a nombre ' +
        'de quién quedar. Elige un cliente en la caja y vuelve a mandarla.',
    );
  }
}

/**
 * LA CAJA ESTÁ CERRADA Y NADIE CONFIRMÓ VENDER IGUAL (03-11-2026). Se vuelve a
 * mandar con `conCajaCerrada`, o se abre la caja primero.
 */
export class CajaCerradaAlVenderException extends ErrorDeVentas {
  readonly code = 'CAJA_CERRADA_AL_VENDER';

  constructor() {
    super('La caja está cerrada. Ábrela para que esta venta entre al cuadre; si vendes igual, queda fuera del cuadre.');
  }
}

/**
 * VENDER SIN BOLETA EN UN NEGOCIO QUE EMITE CON EL SII, SIN LA CLAVE DE UN
 * ADMINISTRADOR (28-11-2026). Se pide con `POST /mostrador/autorizar-interno`
 * y se manda con la venta (`autorizacionInternoId`).
 */
export class InternoSinAutorizarException extends ErrorDeVentas {
  readonly code = 'INTERNO_SIN_AUTORIZAR';

  constructor(conAutorizacion: boolean) {
    super(
      conAutorizacion
        ? 'La autorización para vender sin boleta venció o ya se usó. Pide de nuevo la clave de un administrador.'
        : 'Vender sin boleta pide la clave de un administrador: este negocio emite sus boletas con el SII.',
    );
  }
}

/**
 * #57 (revisión del 28-11-2026): la venta que dice venir de una guía no es su
 * factura. El motivo dice cuál de las condiciones no se cumple.
 */
export class VentaNoCalzaConLaGuiaException extends ErrorDeVentas {
  readonly code = 'LA_VENTA_NO_CALZA_CON_LA_GUIA';

  constructor(readonly motivo: string) {
    super(`Esta venta no se puede hacer desde la guía: ${motivo}.`);
  }
}

/**
 * #56 (revisión del 28-11-2026): la guía ya tiene su venta. `datosParaLaPantalla.ventaId`
 * viaja en la respuesta HTTP: con él la pantalla retoma esa venta (la emite si
 * falta y marca la guía) en vez de sacar una segunda factura al mismo cliente.
 */
export class LaGuiaYaTieneVentaException extends ErrorDeVentas {
  readonly code = 'LA_GUIA_YA_TIENE_VENTA';
  readonly datosParaLaPantalla: { ventaId: string };

  constructor(ventaId: string) {
    super('Esta guía ya tiene su venta. Vuelve a facturarla desde la guía para terminar la que ya está hecha.');
    this.datosParaLaPantalla = { ventaId };
  }
}
