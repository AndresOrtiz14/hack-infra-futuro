import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza fiscal. */
export abstract class ErrorDeFiscal extends ErrorDeNegocio {}

// ---------- CAF y folios ----------

/**
 * El nombre del papel por su código del SII, para los mensajes que lee el
 * comerciante: él conoce "boleta", no "DTE 39". No se importa de `TipoDte`
 * porque ese VO ya importa este archivo (sería un ciclo).
 */
const NOMBRE_DEL_PAPEL: Record<number, string> = {
  33: 'factura',
  34: 'factura exenta',
  39: 'boleta',
  41: 'boleta exenta',
  52: 'guía de despacho',
  56: 'nota de débito',
  61: 'nota de crédito',
};

function nombreDelPapel(codigo: number): string {
  return NOMBRE_DEL_PAPEL[codigo] ?? 'documento';
}

export class ConsumoDeFoliosInvalidoException extends ErrorDeFiscal {
  readonly code = 'CONSUMO_DE_FOLIOS_INVALIDO';

  constructor(detalle: string) {
    super(`El resumen de ventas diarias no se puede armar: ${detalle}`);
  }
}

export class SinCafVigenteException extends ErrorDeFiscal {
  readonly code = 'SIN_CAF_VIGENTE';

  constructor(codigoTipoDte: number) {
    // El "(DTE 39)" del final no es para el comerciante: el aviso de la tarea
    // que falló arma su texto con este motivo y lo reconoce buscando "folio" y
    // el número del DTE (`on-evento-de-outbox-fracasado.handler.ts` y el
    // `aviso-en-palabras` del front). Sin él, no sabría de qué papel hablar.
    super(`No quedan folios vigentes de ${nombreDelPapel(codigoTipoDte)} (DTE ${codigoTipoDte})`);
  }
}

/**
 * EMITIR LAS VENTAS QUE QUEDARON SIN BOLETA, SIN FOLIOS TODAVÍA. Devolverlas a
 * la cola sin folios sería repetir el mismo fracaso tres horas más; se dice
 * antes y se dice qué cargar.
 */
export class FaltanFoliosParaEmitirException extends ErrorDeFiscal {
  readonly code = 'FALTAN_FOLIOS_PARA_EMITIR';

  constructor(codigoTipoDte: number) {
    super(
      `Todavía no tienes folios de ${nombreDelPapel(codigoTipoDte)}. ` +
        'Cárgalos en Configuración, pestaña SII, y vuelve a apretar Emitir.',
    );
  }
}

export class CafAgotadoException extends ErrorDeFiscal {
  readonly code = 'CAF_AGOTADO';

  constructor(cafId: string) {
    super(`Se acabaron los folios de ese rango. Pide un archivo de folios nuevo en el SII y súbelo en Configuración, pestaña SII.`);
  }
}

export class CafVencidoException extends ErrorDeFiscal {
  readonly code = 'CAF_VENCIDO';

  constructor(cafId: string, fechaVencimiento: Date) {
    super(
      // Sin el id: es un uuid que el comerciante no tiene dónde buscar.
      `Un archivo de folios está vencido desde ${fechaVencimiento.toISOString().slice(0, 10)}: ` +
        'no se pueden asignar folios con él',
    );
  }
}

export class FolioInvalidoException extends ErrorDeFiscal {
  readonly code = 'FOLIO_INVALIDO';

  constructor(valor: number) {
    super(`Folio inválido: ${valor} (debe ser un entero mayor que 0)`);
  }
}

export class RangoFoliosInvalidoException extends ErrorDeFiscal {
  readonly code = 'RANGO_FOLIOS_INVALIDO';

  constructor(desde: number, hasta: number) {
    super(`Rango de folios inválido: [${desde}, ${hasta}] (se exigen enteros > 0 con desde ≤ hasta)`);
  }
}

export class ArchivoCafNoReconocidoException extends ErrorDeFiscal {
  readonly code = 'ARCHIVO_CAF_NO_RECONOCIDO';

  constructor(detalle: string) {
    super(`El archivo no parece un archivo de folios del SII: ${detalle}`);
  }
}

export class CafDeOtroTipoDteException extends ErrorDeFiscal {
  readonly code = 'CAF_DE_OTRO_TIPO_DTE';

  constructor(codigoDelArchivo: number, codigoElegido: number) {
    super(
      `El archivo de folios es de ${nombreDelPapel(codigoDelArchivo)}, ` +
        `pero se eligió cargarlo como ${nombreDelPapel(codigoElegido)}.`,
    );
  }
}

/**
 * FOLIOS DE OTRA EMPRESA. El SII los firmó para el RUT que dicen adentro, y
 * con ellos todo documento de este negocio sale rechazado. Se rechaza el
 * archivo antes de guardarlo: guardado, el mostrador decía "ya tienes folios"
 * y cada venta gastaba uno que no sirve.
 */
export class CafDeOtroRutException extends ErrorDeFiscal {
  readonly code = 'CAF_DE_OTRO_RUT';

  constructor(rutDelArchivo: string, rutDelNegocio: string | null) {
    super(
      `Estos folios son del RUT ${rutDelArchivo}` +
        (rutDelNegocio ? ` y tu negocio es el RUT ${rutDelNegocio}` : ', que no es el de tu negocio') +
        '. No se cargaron. Descarga en el SII los folios de tu propio RUT y súbelos de nuevo.',
    );
  }
}

/**
 * FOLIOS DE OTRO RUT, DESCUBIERTOS AL TIMBRAR (F2.5 del ciclo fiscal del 01-12).
 * Un lote cargado antes de que la carga revisara el RUT, o un negocio al que
 * después le cambiaron el RUT: el timbre saldría con un RUT que no es el del
 * CAF, el SII lo rechazaría y el folio se quemaría. No se timbra: el documento
 * queda esperando, sin rechazar, hasta que alguien cargue los folios correctos.
 */
export class CafDeOtroRutAlTimbrarException extends ErrorDeFiscal {
  readonly code = 'CAF_DE_OTRO_RUT_AL_TIMBRAR';

  constructor(rutDelArchivo: string, rutDelNegocio: string) {
    super(
      `Los folios con que se iba a timbrar este documento son del RUT ${rutDelArchivo} y tu negocio es el RUT ${rutDelNegocio}. ` +
        'No se timbró ni se mandó al SII: queda esperando. Hay que cargar los folios de tu propio RUT y volver a timbrar este documento con ellos.',
    );
  }
}

/** "13/03/2027", como lo lee el comerciante. */
function enDiaMesAnio(fecha: Date): string {
  const iso = fecha.toISOString().slice(0, 10);
  const [anio, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${anio}`;
}

/**
 * EL ARCHIVO DE FOLIOS YA VENCIÓ AL CARGARLO. El SII da seis meses para usar
 * los folios; guardado, el mostrador decía "ya tienes folios" y no podía
 * asignar ninguno.
 */
export class CafVencidoAlCargarException extends ErrorDeFiscal {
  readonly code = 'CAF_VENCIDO_AL_CARGAR';

  constructor(vencio: Date) {
    super(
      `Este archivo de folios venció el ${enDiaMesAnio(vencio)}: el SII da seis meses para usarlos. ` +
        'No se cargó. Pide folios nuevos en el SII y sube ese archivo.',
    );
  }
}

/**
 * EL RANGO SE PISA CON OTRO YA CARGADO. Dos archivos con folios en común
 * terminan dando el mismo folio a dos documentos.
 */
export class CafChocaConOtroCargadoException extends ErrorDeFiscal {
  readonly code = 'CAF_CHOCA_CON_OTRO_CARGADO';

  constructor(tipoDte: number, nuevo: { desde: number; hasta: number }, cargado: { desde: number; hasta: number }) {
    super(
      `Este archivo trae los folios del ${nuevo.desde} al ${nuevo.hasta} de ${nombreDelPapel(tipoDte)}, ` +
        `y ya tienes cargado otro con los folios del ${cargado.desde} al ${cargado.hasta}. ` +
        'Un mismo folio no puede ir en dos documentos, así que no se cargó. ' +
        'Revisa que sea el archivo nuevo que bajaste del SII.',
    );
  }
}

/** UN FOLIO DEL ARCHIVO YA SE USÓ en un documento emitido. */
/**
 * LOS MISMOS FOLIOS YA ESTÁN EN OTRO NEGOCIO DEL MISMO RUT (01-12-2026). El
 * SII numera por RUT: los dos repartirían los mismos folios y rechazaría los
 * repetidos. El mensaje no dice qué negocio es.
 */
export class CafCargadoEnOtroNegocioException extends ErrorDeFiscal {
  readonly code = 'CAF_CARGADO_EN_OTRO_NEGOCIO';

  constructor(tipoDte: number, rango: { desde: number; hasta: number }) {
    super(
      `Los folios del ${rango.desde} al ${rango.hasta} de ${nombreDelPapel(tipoDte)} de este archivo ya están cargados ` +
        'en otro negocio de HiGestio con el mismo RUT. Un mismo folio no puede ir en dos documentos, así que no se cargó. ' +
        'Pide folios nuevos en el SII para este negocio y súbelos.',
    );
  }
}

export class CafConFoliosYaUsadosException extends ErrorDeFiscal {
  readonly code = 'CAF_CON_FOLIOS_YA_USADOS';

  constructor(tipoDte: number, folio: number) {
    super(
      `El folio ${folio} de este archivo ya se usó en una ${nombreDelPapel(tipoDte)} que emitiste. ` +
        'Un folio va en un solo documento, así que no se cargó. Revisa que sea el archivo nuevo que bajaste del SII.',
    );
  }
}

/**
 * FOLIOS DEL OTRO SII. Los de pruebas no sirven para emitir de verdad, y los de
 * verdad se gastarían en documentos sin valor. El archivo lo dice en su `<IDK>`.
 */
export class CafDeOtroAmbienteException extends ErrorDeFiscal {
  readonly code = 'CAF_DE_OTRO_AMBIENTE';

  constructor(sonDePrueba: boolean) {
    super(
      sonDePrueba
        ? 'Estos folios son del ambiente de pruebas del SII y tu negocio emite de verdad: con ellos cada documento ' +
            'saldría rechazado. No se cargaron. Pide los folios en el sitio normal del SII, no en el de pruebas, y súbelos.'
        : 'Estos folios son de verdad y tu negocio está emitiendo en el ambiente de pruebas: se gastarían en ' +
            'documentos sin valor. No se cargaron. Súbelos cuando tu negocio pase a emitir de verdad.',
    );
  }
}

/** EL ARCHIVO NO LO FIRMÓ EL SII, o se tocó después de bajarlo. */
export class CafSinFirmaDelSiiException extends ErrorDeFiscal {
  readonly code = 'CAF_SIN_FIRMA_DEL_SII';

  constructor() {
    super(
      'Este archivo de folios no trae la firma del SII o se modificó después de bajarlo. No se cargó. ' +
        'Bájalo de nuevo desde el sitio del SII y súbelo sin abrirlo ni editarlo.',
    );
  }
}

/**
 * SIN LA LLAVE PARA TIMBRAR, O CON UNA QUE NO ES LA SUYA (01-12-2026). El
 * archivo del SII trae la llave privada con que se timbra cada documento, y el
 * SII revisa el timbre con la pública que firmó. Sin ella, o con otra, cada
 * boleta sale rechazada.
 */
export class CafLlavePrivadaNoCalzaException extends ErrorDeFiscal {
  readonly code = 'CAF_LLAVE_PRIVADA_NO_CALZA';

  constructor() {
    super(
      'Este archivo de folios no trae la llave para timbrar los documentos, o trae una que no es la suya. ' +
        'No se cargó. Bájalo de nuevo desde el sitio del SII y súbelo sin abrirlo ni editarlo.',
    );
  }
}

export class PeriodoDelLibroInvalidoException extends ErrorDeFiscal {
  readonly code = 'PERIODO_DEL_LIBRO_INVALIDO';

  constructor(periodo: string, detalle?: string) {
    super(
      detalle
        ? `No se pudo armar el libro de guías: ${detalle}.`
        : `El mes "${periodo}" no se entiende: elige un mes, por ejemplo 2026-10.`,
    );
  }
}

/** Para firmar el libro de guías hace falta el certificado digital del negocio. */
export class LibroSinCertificadoException extends ErrorDeFiscal {
  readonly code = 'LIBRO_SIN_CERTIFICADO';

  constructor() {
    super(
      'Para armar el libro de guías hace falta tu certificado digital vigente: el SII lo recibe firmado. ' +
        'Súbelo en Configuración, en la pestaña del SII.',
    );
  }
}

// ---------- Pedido automático de folios ----------

/**
 * Lo que el SII entrega no se devuelve y vence a los seis meses: un número
 * gigante tipeado de más es un rango quemado entero. El tope es generoso para
 * el que vende mucho y corto para el error de dedo.
 */
export class CantidadDeFoliosFueraDeRangoException extends ErrorDeFiscal {
  readonly code = 'CANTIDAD_DE_FOLIOS_FUERA_DE_RANGO';

  constructor(cantidad: number, minima: number, maxima: number) {
    super(
      `La cantidad de folios a pedir tiene que ser un número entero entre ${minima} y ` +
        `${maxima.toLocaleString('es-CL')}, y llegó ${cantidad.toLocaleString('es-CL')}.`,
    );
  }
}

export class FrecuenciaDePedidoNoPermitidaException extends ErrorDeFiscal {
  readonly code = 'FRECUENCIA_DE_PEDIDO_NO_PERMITIDA';

  constructor(cadaDias: number, permitidas: readonly number[]) {
    super(`Los folios se revisan cada ${permitidas.join(', ')} días, no cada ${cadaDias}.`);
  }
}

// ---------- Folios apartados por la caja instalada ----------

/** Lo que la caja pidió no se puede apartar tal como vino (tipo, cantidad, emisión apagada). */
export class PedidoDeFoliosDeLaCajaInvalidoException extends ErrorDeFiscal {
  readonly code = 'PEDIDO_DE_FOLIOS_DE_LA_CAJA_INVALIDO';
}

/** No hay de dónde apartar: sin folios cargados, vencidos o agotados. */
export class SinFoliosParaLaCajaException extends ErrorDeFiscal {
  readonly code = 'SIN_FOLIOS_PARA_LA_CAJA';

  constructor(codigoTipoDte: number) {
    super(
      `No quedan folios de ${nombreDelPapel(codigoTipoDte)} para apartarle a la caja. ` +
        'Carga folios nuevos en Configuración, en Facturación electrónica, y vuelve a intentarlo.',
    );
  }
}

/**
 * La caja (o el negocio) ya tiene apartados sin usar hasta el tope: no se
 * aparta más hasta que suban las ventas o se anulen los de una caja perdida.
 */
export class DemasiadosFoliosSinUsarException extends ErrorDeFiscal {
  readonly code = 'DEMASIADOS_FOLIOS_SIN_USAR';

  constructor(tope: 'caja' | 'negocio', sinUsar: number, codigoTipoDte: number) {
    const papel = nombreDelPapel(codigoTipoDte);
    super(
      tope === 'caja'
        ? `Esta caja ya tiene ${sinUsar} folios de ${papel} apartados sin usar, y no se le apartan más. ` +
            'Sube las ventas que tiene pendientes y vuelve a intentarlo. Si la caja se perdió o se reinstaló, ' +
            'anula sus folios en Configuración, Boletas y facturas electrónicas, Cajas instaladas.'
        : `Las cajas de tu negocio ya tienen ${sinUsar} folios de ${papel} apartados sin usar, y no se apartan más. ` +
            'Sube las ventas pendientes de cada caja, y anula los folios de las que ya no uses en Configuración, ' +
            'Boletas y facturas electrónicas, Cajas instaladas.',
    );
  }
}

/**
 * El folio con que la caja imprimió la boleta no se puede usar para esta
 * venta: no es de esta caja, ya lo usó otra venta, no está apartado, o la
 * venta ya tiene otro. El mensaje dice cuál.
 */
export class FolioDeLaCajaNoValeException extends ErrorDeFiscal {
  readonly code = 'FOLIO_DE_LA_CAJA_NO_VALE';
}

/** Anular los folios de una caja que no apartó ninguno, o que es de otro negocio. */
export class CajaInstaladaNoEncontradaException extends ErrorDeFiscal {
  readonly code = 'CAJA_INSTALADA_NO_ENCONTRADA';

  constructor() {
    super('Esa caja no tiene folios apartados en este negocio.');
  }
}

/**
 * La clave que se escribió no es la de un administrador activo. Mismo código
 * que el resto del sistema (`CLAVE_INCORRECTA`, 409 y nunca 401: equivocarse
 * al tipear la clave del jefe no te echa del sistema).
 */
export class ClaveDeAdminIncorrectaException extends ErrorDeFiscal {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('La clave no es de un administrador del negocio. Pídele a uno que la escriba de nuevo.');
  }
}

/** El motivo de la anulación no cabe en el registro de folios anulados. */
export class MotivoDeAnulacionInvalidoException extends ErrorDeFiscal {
  readonly code = 'MOTIVO_DE_ANULACION_INVALIDO';

  constructor(maximo: number) {
    super(`El motivo de la anulación puede tener hasta ${maximo} letras.`);
  }
}

// ---------- Ambiente SII ----------

/**
 * No se cae en un ambiente por defecto a propósito. Adivinar acá es elegir por
 * el comerciante entre emitir de mentira y emitir de verdad, y las dos
 * equivocaciones son caras: una lo deja sin poder vender, la otra le manda al
 * SII documentos que no quería emitir.
 */
export class AmbienteSiiInvalidoException extends ErrorDeFiscal {
  readonly code = 'AMBIENTE_SII_INVALIDO';

  constructor(valor: string) {
    super(
      `Ambiente del SII inválido: "${valor}". Solo vale 0 o "certificacion" (pruebas) ` +
        'y 1 o "produccion" (emisión real).',
    );
  }
}

// ---------- Certificado digital ----------

export class CertificadoVencidoException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_VENCIDO';

  constructor(certificadoId: string, notValidAfter: Date) {
    super(
      `El certificado digital ${certificadoId} venció el ${notValidAfter.toISOString().slice(0, 10)}: no se puede firmar`,
    );
  }
}

/** La fecha como la lee el comerciante, en hora de Chile: 12-03-2026. */
function enFechaDeChile(fecha: Date): string {
  return fecha.toLocaleDateString('es-CL', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * SE SUBIÓ UN CERTIFICADO QUE YA VENCIÓ. Antes se guardaba y botaba al que
 * estaba vigente: el negocio quedaba sin poder firmar nada, justo por intentar
 * renovar. Se rechaza antes de tocar nada.
 */
export class CertificadoSubidoVencidoException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_SUBIDO_VENCIDO';

  constructor(venceEl: Date, hayOtroVigente: boolean) {
    super(
      `Este certificado venció el ${enFechaDeChile(venceEl)} y con uno vencido el SII rechaza todo. No se cargó` +
        (hayOtroVigente ? ': el que tienes sigue funcionando.' : '.') +
        ' Sube el certificado nuevo que te entregó la empresa certificadora.',
    );
  }
}

/**
 * SE SUBIÓ UN CERTIFICADO QUE TODAVÍA NO EMPIEZA A VALER (su `notBefore` está
 * en el futuro). Hasta ese día lo que firme el SII lo rechaza, y antes entraba
 * igual y botaba al que sí funcionaba. Se rechaza antes de tocar nada.
 */
export class CertificadoTodaviaNoValeException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_TODAVIA_NO_VALE';

  constructor(valeDesde: Date, hayOtroVigente: boolean) {
    super(
      `Este certificado empieza a valer el ${enFechaDeChile(valeDesde)} y hasta entonces el SII rechaza lo que firme. No se cargó` +
        (hayOtroVigente ? ': el que tienes sigue funcionando.' : '.') +
        ' Súbelo de nuevo desde ese día.',
    );
  }
}

/**
 * DOS CARGAS DEL CERTIFICADO A LA VEZ en el mismo negocio (un doble clic, dos
 * pestañas). Queda una sola, la que terminó primero, y esta no: se avisa para
 * que la pantalla no muestre como cargado uno que no quedó.
 */
export class CertificadoCargadoAlMismoTiempoException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_CARGADO_AL_MISMO_TIEMPO';

  constructor() {
    super(
      'Se cargó otro certificado al mismo tiempo y quedó ese. Revisa en Configuración, pestaña SII, cuál quedó; ' +
        'si no es el que querías, vuelve a subirlo.',
    );
  }
}

/**
 * EL CERTIFICADO NUEVO VENCE ANTES QUE EL QUE YA FUNCIONA. Casi siempre es el
 * archivo viejo que quedó en la carpeta de descargas. Puede ser a propósito
 * (cambió el representante legal), así que no se prohíbe: se pide confirmarlo
 * y se vuelve a mandar con `reemplazarAunqueVenzaAntes`.
 */
export class CertificadoVenceAntesQueElVigenteException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_VENCE_ANTES_QUE_EL_VIGENTE';
  readonly datosParaLaPantalla: { venceElNuevo: string; venceElActual: string };

  constructor(venceElNuevo: Date, venceElActual: Date) {
    super(
      `Este certificado vence el ${enFechaDeChile(venceElNuevo)}, antes que el que ya tienes, ` +
        `que vence el ${enFechaDeChile(venceElActual)}. No se cargó. ` +
        'Revisa que sea el archivo nuevo; si de verdad quieres cambiarlo, confírmalo.',
    );
    this.datosParaLaPantalla = {
      venceElNuevo: venceElNuevo.toISOString(),
      venceElActual: venceElActual.toISOString(),
    };
  }
}

/**
 * El archivo del certificado digital no se pudo abrir o leer.
 *
 * Es el error MÁS probable de la puesta en marcha: equivocarse de archivo o de
 * contraseña. Por eso el mensaje nombra las dos causas juntas, que desde afuera
 * se ven igual.
 */
export class CertificadoNoLegibleException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_NO_LEGIBLE';

  constructor(detalle: string) {
    super(`No pudimos leer el certificado digital: ${detalle}`);
  }
}

/**
 * El negocio todavía no subió su certificado, o lo subió antes de que
 * existiera la bóveda y solo quedaron sus datos públicos.
 *
 * Vivía suelta en el adapter de la bóveda, extendiendo `Error` a secas, así que
 * el dueño veía "Error interno del servidor" y este texto se quedaba en el log.
 * Aparece en tres momentos distintos y en todos hay alguien esperando: al pedir
 * folios, al abrir el PDF de un documento y al emitir.
 */
export class CertificadoDelNegocioNoDisponibleException extends ErrorDeFiscal {
  readonly code = 'CERTIFICADO_NO_DISPONIBLE';

  constructor() {
    super(
      'Este negocio todavía no tiene cargado su certificado digital. ' +
        'Súbelo en Configuración, en la sección de facturación electrónica, para poder emitir al SII.',
    );
  }
}

// ---------- DTE (documento tributario electrónico) ----------

export class ReferenciaDteNoResueltaException extends ErrorDeFiscal {
  readonly code = 'REFERENCIA_DTE_NO_RESUELTA';

  constructor(documentoOrigenId: string) {
    super(`Todavía no podemos hacer una nota sobre ese documento: el SII no lo ha aceptado o no tiene folio. Si es de hoy, prueba en unos minutos.`);
  }
}

export class EstadoDteInvalidoException extends ErrorDeFiscal {
  readonly code = 'ESTADO_DTE_INVALIDO';

  constructor(codigo: string) {
    super(`El código '${codigo}' no corresponde a ningún estado de DTE`);
  }
}

export class TipoDteInvalidoException extends ErrorDeFiscal {
  readonly code = 'TIPO_DTE_INVALIDO';

  constructor(codigo: number) {
    super(`El código ${codigo} no corresponde a ningún tipo de DTE del SII`);
  }
}

export class TrackIdInvalidoException extends ErrorDeFiscal {
  readonly code = 'TRACK_ID_INVALIDO';

  constructor(valor: string) {
    super(`TrackId inválido: '${valor}' (no puede ser vacío)`);
  }
}

export class TransicionDteInvalidaException extends ErrorDeFiscal {
  readonly code = 'TRANSICION_DTE_INVALIDA';

  constructor(documentoId: string, desde: string, operacion: string) {
    super(
      `Transición inválida del DTE ${documentoId}: no se puede ${operacion} estando en estado '${desde}'`,
    );
  }
}

/**
 * UN DOCUMENTO QUE EL SII ACEPTÓ NO SE VUELVE A MANDAR (hallazgo F4.9 del
 * ciclo fiscal del 01-12). Tampoco el aceptado con reparos: para el SII ya
 * vale, y mandarlo otra vez con folio nuevo dejaba DOS documentos válidos por
 * la misma venta. Lo que hay que corregir de uno aceptado se corrige con una
 * nota de crédito.
 */
export class DteAceptadoNoSeReemiteException extends ErrorDeFiscal {
  readonly code = 'DTE_ACEPTADO_NO_SE_REEMITE';

  constructor(conReparos: boolean) {
    super(
      (conReparos
        ? 'El SII ya aceptó este documento, con reparos, y para el SII ya vale.'
        : 'El SII ya aceptó este documento.') +
        ' Volver a mandarlo dejaría dos documentos por la misma venta. Si hay algo que corregir, emite una nota de crédito sobre él.',
    );
  }
}

// ---------- Sobres de envío ----------

/** Para dar por recibido un sobre 'enviando' hace falta el número de seguimiento que dio el SII. */
export class NumeroDeSeguimientoRequeridoException extends ErrorDeFiscal {
  readonly code = 'NUMERO_DE_SEGUIMIENTO_REQUERIDO';

  constructor() {
    super('Para dar el sobre por recibido hace falta el número de seguimiento (trackId).');
  }
}

export class TransicionSobreInvalidaException extends ErrorDeFiscal {
  readonly code = 'TRANSICION_SOBRE_INVALIDA';

  constructor(sobreId: string, desde: string, operacion: string) {
    super(
      `Transición inválida del sobre ${sobreId}: no se puede ${operacion} estando en estado '${desde}'`,
    );
  }
}

// ---------- Emisor ----------

export class DatosEmisorInvalidosException extends ErrorDeFiscal {
  readonly code = 'DATOS_EMISOR_INVALIDOS';

  constructor(detalle: string) {
    super(`Faltan datos del negocio para el SII: ${detalle}. Complétalos en Configuración, pestaña SII.`);
  }
}

/**
 * El negocio quiso emitir sin haber cargado sus datos fiscales.
 *
 * En producción esto FALLA en vez de usar un emisor de respaldo: emitir con el
 * RUT de otro contribuyente es un problema fiscal grave, y silencioso, porque
 * el documento sale igual.
 */
export class EmisorNoConfiguradoException extends ErrorDeFiscal {
  readonly code = 'EMISOR_NO_CONFIGURADO';

  constructor() {
    super(
      'Todavía no cargaste los datos fiscales de tu negocio. Ve a Configuración y completa el ' +
        'RUT, la razón social, el giro y la dirección antes de emitir.',
    );
  }
}

// ---------- Respuestas del SII ----------

/**
 * EL SII DIJO QUE NO, Y DIJO POR QUÉ.
 *
 * Estas dos son distintas de todas las demás de este archivo: el texto no lo
 * escribimos nosotros, lo escribió el SII. Y conviene que llegue tal cual,
 * porque el SII le habla al contribuyente en su idioma y suele decirle
 * exactamente qué trámite le falta.
 *
 * El caso que las hizo existir: un cliente pidió folios de boleta y el SII
 * contestó "No puede descargar folios de boleta electrónica. Contribuyente es
 * usuario de Sistema de Emisión de Boletas Electrónicas SII", que era la
 * respuesta completa a por qué no podía emitir. El dueño vio "Error interno del
 * servidor" y el motivo quedó en los logs de Railway, donde no lo iba a buscar
 * nadie.
 *
 * Van separadas porque pasan en momentos muy distintos: una es un trámite que
 * el dueño está haciendo y está mirando; la otra ocurre sola, en el envío de
 * fondo, después de que la venta ya se cobró.
 */
export class FoliosRechazadosPorElSiiException extends ErrorDeFiscal {
  readonly code = 'FOLIOS_RECHAZADOS_POR_EL_SII';

  /**
   * El motivo tal cual lo escribió el SII, sin nuestro prefijo. Lo guarda el
   * pedido automático de folios para el aviso al dueño, que ya dice "no
   * pudimos pedir folios" con sus palabras.
   */
  constructor(readonly motivoDelSii: string) {
    super(`El SII no entregó los folios: ${motivoDelSii}`);
  }
}

/**
 * EL SII YA ASIGNÓ EL RANGO Y NO QUEDÓ CARGADO.
 *
 * Desde que se aprieta "Obtener Folios" (paso 4 de `folios-sii.ts`) el rango es
 * del contribuyente, aunque después falle la descarga, la lectura del archivo o
 * nuestro guardado. Volver a pedir no lo recupera: quema OTRO rango. Lo que
 * sirve es bajar el mismo archivo desde el sitio del SII y cargarlo a mano.
 *
 * Va aparte de `FoliosRechazadosPorElSiiException`, que es el SII diciendo que
 * no ANTES de asignar (la verificación de actividades, el tipo no autorizado):
 * ahí volver a intentar no quema nada.
 */
export class FoliosAsignadosSinCargarException extends ErrorDeFiscal {
  readonly code = 'FOLIOS_ASIGNADOS_SIN_CARGAR';

  constructor(
    /** El rango, si se alcanzó a saber cuál era. */
    readonly rango: { desde: number; hasta: number } | null,
    /** Qué falló, en pocas palabras para el dueño. */
    readonly motivo: string,
    /** El error de fondo, para el log; al dueño no le sirve. */
    readonly detalleTecnico: string | null = null,
  ) {
    super(
      (rango === null
        ? 'Puede que el SII ya haya asignado un rango de folios'
        : `El SII ya asignó los folios del ${rango.desde.toLocaleString('es-CL')} al ${rango.hasta.toLocaleString('es-CL')}`) +
        `, pero no quedaron cargados: ${motivo}. Bájalos desde el sitio del SII, en Timbraje electrónico, ` +
        'reobteniendo el folio, y cárgalos en Configuración, SII. Pedirlos de nuevo asignaría otro rango.',
    );
  }
}

export class EnvioRechazadoPorElSiiException extends ErrorDeFiscal {
  readonly code = 'ENVIO_RECHAZADO_POR_EL_SII';

  constructor(paso: string, motivoDelSii: string) {
    super(`El SII rechazó el envío (${paso}): ${motivoDelSii}`);
  }
}

/**
 * El SII cortó por exceso de peticiones (HTTP 405 en el canal de boleta). No
 * recibió el sobre, como cualquier rechazo, pero el próximo intento tiene que
 * esperar más: reintentar al minuto alarga el corte (F4.5 del ciclo fiscal).
 */
export class EnvioLimitadoPorElSiiException extends EnvioRechazadoPorElSiiException {}

/**
 * EL SII NO ESTÁ DISPONIBLE: no se consiguió el token, la red se cayó antes de
 * conectar o el SII contestó un error suyo (5xx) al pedir el token (R1.1 del
 * repaso fiscal). No salió ningún documento, así que no es un rechazo: el
 * documento no tiene la culpa y el próximo intento no tiene por qué esperar
 * más. Hereda del rechazo para que quien no lo distinga lo siga tratando como
 * "no llegó", que es la verdad.
 */
export class SiiNoDisponibleException extends EnvioRechazadoPorElSiiException {
  constructor(paso: string, detalle: string) {
    super(paso, detalle);
    this.message = `El SII no está disponible (${paso}): ${detalle}`;
  }
}

/**
 * EL SOBRE SALIÓ Y NO HUBO RESPUESTA: se cortó por tiempo o se cayó la
 * conexión con el sobre ya en el cable. El SII puede tenerlo, con sus folios.
 *
 * NO ES UN RECHAZO, y tratarlo como tal es el envío doble: el rechazo suelta
 * los documentos y la corrida siguiente los manda de nuevo con los mismos
 * folios. Esto va por el camino del sobre en duda (`EnviarSobresPendientes`):
 * el sobre queda 'enviando', sus documentos quedan retenidos y no viajan otra
 * vez hasta que alguien le pregunte al SII y lo resuelva.
 */
export class EnvioSinRespuestaDelSiiException extends ErrorDeFiscal {
  readonly code = 'ENVIO_SIN_RESPUESTA_DEL_SII';

  constructor(paso: string, detalle: string) {
    super(`El SII no contestó (${paso}): ${detalle}. Puede que el sobre haya llegado`);
  }
}

// ---------- Certificación de boleta (PRD de la certificación guiada) ----------

const NOMBRE_DEL_PASO: Record<string, string> = {
  postulado: 'la postulación',
  set_pedido: 'el set pedido',
  folios_de_prueba: 'los folios de prueba',
  set_emitido: 'el set',
  revision_pedida: 'la revisión pedida',
  set_aprobado: 'la aprobación del SII',
  declaracion: 'la declaración de cumplimiento',
  desafiliado: 'la desafiliación',
};

/**
 * UN PASO DE LA CERTIFICACIÓN QUE NO TOCA TODAVÍA. El mensaje dice qué falta,
 * porque es lo único que le sirve al que apretó el botón.
 */
export class PasoDeCertificacionFueraDeOrdenException extends ErrorDeFiscal {
  readonly code = 'PASO_DE_CERTIFICACION_FUERA_DE_ORDEN';

  constructor(paso: string, falta: string) {
    super(`Para ${NOMBRE_DEL_PASO[paso] ?? paso} falta ${falta}.`);
  }
}

/**
 * EL ARCHIVO NO SIRVE PARA EL SET. El caso que importa es el de producción: un
 * folio real usado en una prueba se pierde, y uno de prueba colado en la tabla
 * de folios timbraría ventas de verdad con un número sin valor tributario.
 */
export class FoliosDePruebaNoSirvenException extends ErrorDeFiscal {
  readonly code = 'FOLIOS_DE_PRUEBA_NO_SIRVEN';

  constructor(motivo: string) {
    super(`Ese archivo no sirve para el set de pruebas: ${motivo}`);
  }
}

export class FoliosDePruebaInsuficientesException extends ErrorDeFiscal {
  readonly code = 'FOLIOS_DE_PRUEBA_INSUFICIENTES';

  constructor(quedan: number) {
    super(
      quedan === 0
        ? 'No hay folios de prueba cargados. Pídelos en el ambiente de pruebas del SII (de boleta electrónica) y sube el archivo.'
        : `Quedan ${quedan} folios de prueba y el set usa 5. Pide más en el ambiente de pruebas del SII y sube el archivo nuevo.`,
    );
  }
}

/** Lo que falta en el negocio para poder armar el set: los mismos datos con que se emite. */
export class FaltaParaEmitirElSetException extends ErrorDeFiscal {
  readonly code = 'FALTA_PARA_EMITIR_EL_SET';

  constructor(readonly faltantes: string[]) {
    super(`Para emitir el set falta ${faltantes.join(' y ')}.`);
  }
}

export class SetSinEnvioException extends ErrorDeFiscal {
  readonly code = 'SET_SIN_ENVIO';

  constructor() {
    super('Todavía no se ha mandado ningún set de este negocio.');
  }
}

// ---------- Envío del documento al cliente ----------

export class DocumentoSinEnvioAlClienteException extends ErrorDeFiscal {
  readonly code = 'DOCUMENTO_SIN_ENVIO_AL_CLIENTE';

  constructor() {
    super(
      'Este documento no se le manda al cliente: solo las facturas y las notas a nombre de una empresa ' +
        'viajan por correo. La boleta se entrega en papel.',
    );
  }
}

export class DocumentoTodaviaNoAceptadoException extends ErrorDeFiscal {
  readonly code = 'DOCUMENTO_TODAVIA_NO_ACEPTADO';

  constructor() {
    super('El SII todavía no acepta este documento. Se le manda al cliente apenas lo acepte.');
  }
}

export class DemasiadosReenviosAlClienteException extends ErrorDeFiscal {
  readonly code = 'DEMASIADOS_REENVIOS_HOY';

  constructor(tope: number) {
    super(
      `Este documento ya se le mandó ${tope} veces hoy al cliente. Revisa con él el correo y vuelve a intentarlo mañana.`,
    );
  }
}

export class DocumentoNoEncontradoParaEnviarException extends ErrorDeFiscal {
  readonly code = 'DOCUMENTO_DEL_SII_NO_ENCONTRADO';

  constructor() {
    super('Esta venta todavía no tiene documento ante el SII, así que no hay nada que mandarle al cliente.');
  }
}

export class CorreoDeIntercambioInvalidoException extends ErrorDeFiscal {
  readonly code = 'CORREO_DE_INTERCAMBIO_INVALIDO';

  constructor(correo: string) {
    super(`"${correo}" no parece un correo. Revísalo: tiene que ser como dte@empresa.cl.`);
  }
}

// ---------- Intercambio (F5.6) ----------

export class DteRecibidoNoEncontradoException extends ErrorDeFiscal {
  readonly code = 'DTE_RECIBIDO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No existe el documento recibido ${id}.`);
  }
}

/**
 * Solo se acepta o se reclama una factura que llegó bien y que nadie decidió
 * todavía. La razón cambia el mensaje: ya decidida, ilegible o sin a quién
 * contestarle.
 */
export class DteRecibidoNoSePuedeDecidirException extends ErrorDeFiscal {
  readonly code = 'DTE_RECIBIDO_NO_SE_PUEDE_DECIDIR';

  constructor(razon: 'aceptado' | 'reclamado' | 'otro' | 'ilegible' | 'sin-correo' | null) {
    super(
      razon === 'aceptado' || razon === 'reclamado'
        ? `Este documento ya se ${razon === 'aceptado' ? 'aceptó' : 'reclamó'}.`
        : razon === 'otro'
          ? 'Otro administrador acaba de decidir este documento.'
          : razon === 'ilegible'
            ? 'No pudimos leer el documento que llegó para armar la respuesta.'
            : razon === 'sin-correo'
              ? 'No sabemos a qué correo contestarle al emisor de este documento.'
              : 'Este documento no llegó bien, así que no se puede aceptar ni reclamar.',
    );
  }
}
