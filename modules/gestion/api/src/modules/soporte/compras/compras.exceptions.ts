import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { Money } from '@shared/domain/value-objects/money.vo';
import type { CodigoTipoDocumentoCompra } from './domain/value-objects/tipo-documento-compra.vo';

/** Base de todo lo que lanza compras. */
export abstract class ErrorDeCompras extends ErrorDeNegocio {}

// ---------- Proveedores ----------

export class NombreProveedorVacioException extends ErrorDeCompras {
  readonly code = 'NOMBRE_PROVEEDOR_VACIO';

  constructor() {
    super('El nombre del proveedor no puede estar vacío');
  }
}

export class NumeroDocumentoVacioException extends ErrorDeCompras {
  readonly code = 'NUMERO_DOCUMENTO_VACIO';

  constructor() {
    super('El número de documento del proveedor no puede estar vacío');
  }
}

export class ProveedorYaInactivoException extends ErrorDeCompras {
  readonly code = 'PROVEEDOR_YA_INACTIVO';

  constructor(id: string) {
    super(`Ese proveedor ya está inactivo`);
  }
}

export class ProveedorNoEncontradoException extends ErrorDeCompras {
  readonly code = 'PROVEEDOR_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese proveedor. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

export class ProveedorYaActivoException extends ErrorDeCompras {
  readonly code = 'PROVEEDOR_YA_ACTIVO';

  constructor() {
    super('Ese proveedor ya está en la lista. Actualiza la pantalla para verlo.');
  }
}

/**
 * RN-01: el RUT del proveedor es único en el negocio, esté en la lista o
 * quitado. Es una regla ENTRE agregados, así que la valida el caso de uso.
 *
 * Los dos casos se dicen distinto porque se arreglan distinto: el que está en
 * la lista se busca, y el quitado se reactiva. Antes los dos terminaban en "El
 * sistema tuvo un problema", y el quitado no tenía salida: no aparecía en la
 * lista ni se podía volver a crear.
 */
export class RutProveedorDuplicadoException extends ErrorDeCompras {
  readonly code = 'RUT_PROVEEDOR_DUPLICADO';

  constructor(rut: string, duenio: { nombre: string }) {
    super(`El RUT ${rut} ya lo tiene "${duenio.nombre}". Búscalo en la lista de proveedores.`);
  }
}

/**
 * Se dice distinto al crear que al corregir, porque la salida es otra:
 *
 * - AL CREAR, lo que sirve es volver a poner al quitado. Se nombra el lugar con
 *   las palabras que tiene la pantalla: el botón está al final de Proveedores y
 *   dice "Ver los N proveedores quitados" (antes decía "en Quitados", y no hay
 *   nada que se llame así).
 * - AL CORREGIR otro proveedor, reactivar al quitado no es lo que la persona
 *   quiere: le dejaría dos proveedores para el mismo negocio y la deuda
 *   repartida. Pasarle el RUT tampoco se ofrece, porque las facturas del
 *   quitado lo necesitan para el libro de compras. Lo que sí puede hacer es
 *   guardar este sin RUT.
 */
export class RutDeProveedorQuitadoException extends ErrorDeCompras {
  readonly code = 'RUT_DE_PROVEEDOR_QUITADO';

  constructor(rut: string, duenio: { nombre: string }, opciones: { corrigiendo?: boolean } = {}) {
    super(
      opciones.corrigiendo === true
        ? `El RUT ${rut} es de "${duenio.nombre}", que quitaste de la lista, y no puede quedar en dos proveedores. ` +
            'Para guardar este, deja el RUT vacío.'
        : `El RUT ${rut} es de "${duenio.nombre}", que quitaste de la lista. ` +
            'Vuelve a ponerlo en vez de crearlo de nuevo: está al final de Proveedores, en los proveedores quitados, con sus facturas.',
    );
  }
}

// ---------- Envases de proveedor ----------

export class MovimientoDeEnvasesVacioException extends ErrorDeCompras {
  readonly code = 'MOVIMIENTO_DE_ENVASES_VACIO';

  constructor() {
    super('Anota cuántos cajones te dejaron o cuántos devolviste: los dos en cero no mueven nada');
  }
}

// ---------- Categorías de gasto ----------

export class NombreCategoriaGastoVacioException extends ErrorDeCompras {
  readonly code = 'NOMBRE_CATEGORIA_GASTO_VACIO';

  constructor() {
    super('El nombre de la categoría de gasto no puede estar vacío');
  }
}

export class CategoriaGastoYaActivaException extends ErrorDeCompras {
  readonly code = 'CATEGORIA_GASTO_YA_ACTIVA';

  constructor(id: string) {
    super(`Esa categoría de gasto ya está activa`);
  }
}

export class CategoriaGastoYaInactivaException extends ErrorDeCompras {
  readonly code = 'CATEGORIA_GASTO_YA_INACTIVA';

  constructor(id: string) {
    super(`Esa categoría de gasto ya está inactiva`);
  }
}

export class CategoriaGastoNoEncontradaException extends ErrorDeCompras {
  readonly code = 'CATEGORIA_GASTO_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa categoría de gasto. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/**
 * RN-17: el nombre de categoría es único por tenant. La unicidad es una
 * invariante ENTRE agregados, por eso la valida el caso de uso (con
 * `existeNombre`) y no la entidad.
 */
export class NombreCategoriaGastoDuplicadoException extends ErrorDeCompras {
  readonly code = 'NOMBRE_CATEGORIA_GASTO_DUPLICADO';

  constructor(nombre: string) {
    super(`Ya existe una categoría de gasto llamada '${nombre}'`);
  }
}

// ---------- Gastos ----------

export class DescripcionGastoVaciaException extends ErrorDeCompras {
  readonly code = 'DESCRIPCION_GASTO_VACIA';

  constructor() {
    super('La descripción del gasto no puede estar vacía');
  }
}

export class MontoGastoInvalidoException extends ErrorDeCompras {
  readonly code = 'MONTO_GASTO_INVALIDO';

  constructor(monto: Money) {
    super(`El monto del gasto tiene que ser mayor que $0 (pusiste ${monto.toString()}).`);
  }
}

export class IvaDelGastoInvalidoException extends ErrorDeCompras {
  readonly code = 'IVA_DEL_GASTO_INVALIDO';

  constructor() {
    super('El IVA de la factura tiene que ser menor que el total del gasto. Revisa los números de la factura.');
  }
}

export class EstadoGastoInvalidoException extends ErrorDeCompras {
  readonly code = 'ESTADO_GASTO_INVALIDO';

  constructor(codigo: string) {
    super(`Estado de gasto inválido: '${codigo}' (se espera registrado o anulado)`);
  }
}

export class GastoYaAnuladoException extends ErrorDeCompras {
  readonly code = 'GASTO_YA_ANULADO';

  constructor(id: string) {
    super(`Ese gasto ya está anulado`);
  }
}

export class MedioPagoInvalidoException extends ErrorDeCompras {
  readonly code = 'MEDIO_PAGO_INVALIDO';

  constructor(codigo: string) {
    super(
      `Medio de pago inválido: '${codigo}' (se espera efectivo, transferencia, tarjeta o cheque)`,
    );
  }
}

/**
 * Anular un gasto de OTRO día pide la clave de un administrador. Mismo código
 * que la caja (`CLAVE_INCORRECTA`, 409 y nunca 401: equivocarse al tipear la
 * clave del jefe no te echa del sistema).
 */
export class ClaveParaAnularGastoException extends ErrorDeCompras {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super(
      'Ese gasto es de otro día: para anularlo hace falta la clave de un administrador. ' +
        'Pídele a quien administra que la escriba.',
    );
  }
}

/**
 * El gasto de HOY también pide la clave de un administrador cuando lo anula
 * otra persona que la que lo anotó, o cuando la caja de la que salió ya se
 * cerró contando. Código propio para que la pantalla abra la ventana de la
 * clave en vez de mostrar solo el error.
 */
export class ClaveParaAnularGastoDeHoyException extends ErrorDeCompras {
  readonly code = 'CLAVE_PARA_ANULAR_GASTO';

  constructor(readonly motivo: 'lo-anoto-otro' | 'caja-cerrada') {
    super(
      motivo === 'lo-anoto-otro'
        ? 'Ese gasto lo anotó otra persona: para anularlo hace falta la clave de un administrador. Pídele a quien administra que la escriba.'
        : 'La caja de ese gasto ya se cerró contando: para anularlo hace falta la clave de un administrador. Pídele a quien administra que la escriba.',
    );
  }
}

/**
 * ANULAR UNA COMPRA PIDE LA CLAVE DE UN ADMINISTRADOR (revisión del
 * 28-11-2026). Anular saca del stock lo que la compra metió, revierte el costo
 * y borra la deuda con el proveedor: con solo el permiso de Gastos, cualquiera
 * hacía desaparecer mercadería y deuda de cualquier fecha. Mismo código que la
 * clave del gasto y de la caja: equivocarse al tipearla no te echa del sistema.
 */
export class ClaveParaAnularCompraException extends ErrorDeCompras {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super(
      'Para anular una compra hace falta la clave de un administrador. Pídele a quien administra que la escriba.',
    );
  }
}

export class GastoNoEncontradoException extends ErrorDeCompras {
  readonly code = 'GASTO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese gasto. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

// ---------- Facturas de compra y artículos ----------

export class CantidadArticuloInvalidaException extends ErrorDeCompras {
  readonly code = 'CANTIDAD_ARTICULO_INVALIDA';

  constructor(cantidad: number) {
    super(`La cantidad tiene que ser mayor que 0 (pusiste ${cantidad}). Revisa el renglón.`);
  }
}

export class DescripcionArticuloVaciaException extends ErrorDeCompras {
  readonly code = 'DESCRIPCION_ARTICULO_VACIA';

  constructor() {
    super('La descripción del artículo de compra no puede estar vacía');
  }
}

export class PrecioUnitarioInvalidoException extends ErrorDeCompras {
  readonly code = 'PRECIO_UNITARIO_INVALIDO';

  constructor(precio: Money) {
    super(`El precio no puede ser negativo (pusiste ${precio.toString()}). Revisa el renglón.`);
  }
}

/** El impuesto a las bebidas corregido a mano no puede ser negativo. */
export class ImpuestoALasBebidasInvalidoException extends ErrorDeCompras {
  readonly code = 'IMPUESTO_A_LAS_BEBIDAS_INVALIDO';

  constructor(monto: number) {
    super(
      `El impuesto a las bebidas no puede ser negativo (pusiste $${Math.round(monto).toLocaleString('es-CL')}). Copia el que dice la factura.`,
    );
  }
}

export class FacturaCompraSinItemsException extends ErrorDeCompras {
  readonly code = 'FACTURA_COMPRA_SIN_ITEMS';

  constructor() {
    super('La factura de compra debe tener al menos un ítem');
  }
}

export class EstadoFacturaCompraInvalidoException extends ErrorDeCompras {
  readonly code = 'ESTADO_FACTURA_COMPRA_INVALIDO';

  constructor(codigo: string) {
    super(
      `Estado de factura de compra inválido: '${codigo}' (se espera pendiente, pagada o anulada)`,
    );
  }
}

export class TipoDocumentoCompraInvalidoException extends ErrorDeCompras {
  readonly code = 'TIPO_DOCUMENTO_COMPRA_INVALIDO';

  constructor(codigo: string) {
    super(`"${codigo}" no es un tipo de documento de compra (factura, boleta o sin_documento)`);
  }
}

export class CompraNoAnulableException extends ErrorDeCompras {
  readonly code = 'COMPRA_NO_ANULABLE';

  constructor(id: string, estado: string) {
    super(
      estado === 'anulada'
        ? 'Esa compra ya estaba anulada.'
        : 'Esa compra ya está pagada, así que no se puede anular. Si la pagaste por error, anota el reverso en la caja.',
    );
  }
}

export class CompraNoPagableException extends ErrorDeCompras {
  readonly code = 'COMPRA_NO_PAGABLE';

  constructor(id: string, estado: string) {
    super(
      estado === 'anulada'
        ? 'Esa compra está anulada, así que no hay nada que pagar.'
        : 'Esa compra ya está pagada.',
    );
  }
}

/**
 * RN-02: la misma factura del mismo proveedor no se carga dos veces.
 *
 * Cargarla dos veces duplica la deuda y mete la mercadería dos veces al stock.
 * La anulada NO cuenta: anular es decir "esta carga estaba mal", y el papel del
 * proveedor sigue teniendo su número real, que es el que va al libro.
 *
 * ACÁ NO SE LE DICE "ANÚLALA Y VUELVE A CARGARLA", y no es un olvido. Desde
 * el 22-09 anular SÍ saca del stock las unidades (inventario escucha
 * `compra.anulada`), pero NO deshace el costo: un precio mal tipeado de 9.999
 * anulado y recargado a 1.500 deja el costo en 5.750, no en 1.500. Cuando el
 * costo también se deshaga, esta frase vuelve.
 */
export class FacturaCompraRepetidaException extends ErrorDeCompras {
  readonly code = 'FACTURA_COMPRA_REPETIDA';

  /**
   * El papel se nombra como es: una boleta repetida que el mensaje llamaba
   * "factura" mandaba a buscar algo que no estaba.
   */
  constructor(numeroDocumento: string, tipoDocumento: CodigoTipoDocumentoCompra = 'factura') {
    const papel: Record<CodigoTipoDocumentoCompra, string> = {
      factura: 'La factura',
      factura_exenta: 'La factura exenta',
      boleta: 'La boleta',
      sin_documento: 'La compra',
      nota_credito: 'La nota de crédito',
    };
    super(
      `${papel[tipoDocumento]} N° ${numeroDocumento} de ese proveedor ya está cargada. ` +
        'Búscala en Compras, en todas las de ese proveedor.',
    );
  }
}

export class FacturaCompraNoEncontradaException extends ErrorDeCompras {
  readonly code = 'FACTURA_COMPRA_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos esa factura de compra. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

export class LineaDeCompraNoEncontradaException extends ErrorDeCompras {
  readonly code = 'LINEA_DE_COMPRA_NO_ENCONTRADA';

  constructor(indice: number) {
    super(
      'Ese renglón no está en la factura. Puede que la pantalla esté desactualizada: vuelve a abrirla.',
    );
  }
}

/**
 * Una compra anulada ya no mete mercadería: al anularla, lo que había entrado
 * salió del stock. Reintentar un renglón suyo la volvería a dejar fantasma.
 */
export class CompraAnuladaNoRecibeMercaderiaException extends ErrorDeCompras {
  readonly code = 'COMPRA_ANULADA_NO_RECIBE_MERCADERIA';

  constructor() {
    super(
      'Esta compra está anulada, así que su mercadería ya no entra al stock. Si la mercadería llegó de verdad, carga la compra de nuevo.',
    );
  }
}

/**
 * La nota de crédito no mete mercadería: si se devolvió, la saca (con
 * `nota_credito:{id}:{renglón}`, no con la referencia de una compra). Su
 * recepción salía con todos los renglones "sin entrar", y reintentarlos metía
 * al stock como compra lo que se había devuelto (auditoría del 12-11-2026).
 */
export class NotaDeCreditoNoTieneRecepcionException extends ErrorDeCompras {
  readonly code = 'NOTA_DE_CREDITO_NO_TIENE_RECEPCION';

  constructor() {
    super(
      'Una nota de crédito no mete mercadería al stock: si devolviste algo, sale con la nota. Lo ves en el historial de cada producto, en Stock.',
    );
  }
}

// ---------- Factura desde el XML del proveedor ----------

/** El archivo no se puede leer como factura: está roto, es otro papel o no es XML. */
export class XmlDeFacturaIlegibleException extends ErrorDeCompras {
  readonly code = 'XML_DE_FACTURA_ILEGIBLE';

  constructor(motivo: string) {
    super(`No pudimos leer ese archivo como factura: ${motivo}.`);
  }
}

/**
 * Se confirmó una factura que no está en el archivo. Pasa si la pantalla quedó
 * con un archivo y se mandó otro.
 */
export class FacturaNoEstaEnElXmlException extends ErrorDeCompras {
  readonly code = 'FACTURA_NO_ESTA_EN_EL_XML';

  constructor(folio: number) {
    super(
      `La factura ${folio} no está en el archivo que subiste. Vuelve a subir el XML y confírmala de nuevo.`,
    );
  }
}

/**
 * Por ahora entran solas la factura y la factura exenta. Las notas y las guías
 * mueven mercadería de otra forma y todavía se cargan a mano.
 */
export class DocumentoNoSeCargaDesdeXmlException extends ErrorDeCompras {
  readonly code = 'DOCUMENTO_NO_SE_CARGA_DESDE_XML';

  /** El mensaje lo arma quien conoce el tipo: cada papel tiene su salida. */
  constructor(mensaje: string) {
    super(mensaje);
  }
}

/**
 * La factura viene a nombre de otra empresa. No sirve como crédito fiscal del
 * negocio y casi siempre es un archivo equivocado.
 */
export class FacturaANombreDeOtroException extends ErrorDeCompras {
  readonly code = 'FACTURA_A_NOMBRE_DE_OTRO';

  constructor(rutReceptor: string) {
    super(
      `Esta factura está a nombre del RUT ${rutReceptor}, que no es el de tu negocio. Revisa que sea el archivo correcto.`,
    );
  }
}

/**
 * La línea dice venir en una presentación que el producto ya no tiene (la
 * sacaron de la ficha mientras se cargaba la factura). Antes entraba en
 * unidades sueltas sin aviso (revisión del 24-10).
 */
export class PresentacionDeLaCompraNoExisteException extends ErrorDeCompras {
  readonly code = 'PRESENTACION_DE_LA_COMPRA_NO_EXISTE';

  constructor(producto: string) {
    super(
      `"${producto}" ya no tiene la presentación que elegiste en esta línea (la sacaron de su ficha). ` +
        'Vuelve a elegir en qué viene, en caja o en unidades, y guarda de nuevo.',
    );
  }
}

/** Un renglón de mercadería quedó sin decir qué producto es. */
export class RenglonSinProductoException extends ErrorDeCompras {
  readonly code = 'RENGLON_SIN_PRODUCTO';

  constructor(nombre: string) {
    super(`Falta elegir el producto de "${nombre}", o marcarlo como que no es mercadería.`);
  }
}

/** Todos los renglones se marcaron como que no son mercadería. */
export class FacturaSinMercaderiaException extends ErrorDeCompras {
  readonly code = 'FACTURA_SIN_MERCADERIA';

  constructor() {
    super(
      'Ningún renglón de esta factura es mercadería. Si es un servicio o un flete, regístralo como gasto.',
    );
  }
}

/** El producto elegido para un renglón ya no está en el catálogo, o no existe. */
export class ProductoElegidoNoExisteException extends ErrorDeCompras {
  readonly code = 'PRODUCTO_ELEGIDO_NO_EXISTE';

  constructor(nombre: string) {
    super(`El producto que elegiste para "${nombre}" ya no está en tu catálogo. Elige otro.`);
  }
}

// ---------- La casilla de facturas ----------

export class DocumentoDeLaBandejaNoEncontradoException extends ErrorDeCompras {
  readonly code = 'DOCUMENTO_DE_LA_BANDEJA_NO_ENCONTRADO';

  constructor() {
    super('Ese documento ya no está en la bandeja. Puede que otra persona lo haya descartado: vuelve a abrirla.');
  }
}
/**
 * La cuenta con que se quiere pagar el gasto no se puede usar desde el local
 * donde está la sesión: es la caja de otro local, o ya no existe.
 *
 * Antes el gasto quedaba anotado igual y la plata no se descontaba de ninguna
 * caja (tesorería no encontraba la cuenta), así que el gasto existía en la
 * lista y no en el arqueo.
 */
export class CuentaNoDisponibleEnEsteLocalException extends ErrorDeCompras {
  readonly code = 'CUENTA_NO_DISPONIBLE_EN_ESTE_LOCAL';

  constructor() {
    super(
      'Esa cuenta no se puede usar desde este local: es la caja de otro local o ya no existe. ' +
        'Paga con la caja de este local o con una cuenta del negocio, como el banco.',
    );
  }
}

/** Desde "Todos los locales" se eligió un local que no es del negocio o está cerrado. */
export class LocalDelGastoInvalidoException extends ErrorDeCompras {
  readonly code = 'LOCAL_DEL_GASTO_INVALIDO';

  constructor() {
    super('Ese local no existe o está cerrado. Elige uno de tus locales abiertos, o General del negocio.');
  }
}

/** El abono es cero, negativo o más que lo que se debe. */
export class AbonoInvalidoException extends ErrorDeCompras {
  readonly code = 'ABONO_INVALIDO';

  constructor(monto: number, saldo: number) {
    super(
      monto <= 0
        ? 'El abono tiene que ser mayor que cero.'
        : `El abono de $${monto.toLocaleString('es-CL')} es más que lo que se debe ($${saldo.toLocaleString('es-CL')}). Si pagaste todo, escribe $${saldo.toLocaleString('es-CL')}.`,
    );
  }
}

/** La factura tiene abonos: ya salió plata por ella y no se puede anular. */
export class CompraConAbonosNoAnulableException extends ErrorDeCompras {
  readonly code = 'COMPRA_CON_ABONOS_NO_ANULABLE';

  constructor(abonado: number, conNotaDeCredito = false) {
    super(
      abonado > 0
        ? `A esta factura ya le pagaste $${abonado.toLocaleString('es-CL')} en abonos, así que no se puede anular. Si el proveedor te la corrige, carga su nota de crédito.`
        : conNotaDeCredito
          ? 'Esta factura ya tiene aplicada una nota de crédito del proveedor, así que no se puede anular: la nota es la que la corrige.'
          : 'Esta factura ya tiene pagos anotados, así que no se puede anular.',
    );
  }
}

/** La nota de crédito apunta a una factura que no sirve para eso. */
export class FacturaDeLaNotaNoValidaException extends ErrorDeCompras {
  readonly code = 'FACTURA_DE_LA_NOTA_NO_VALIDA';

  constructor(motivo: 'no-existe' | 'otro-proveedor' | 'anulada' | 'es-nota') {
    super(
      motivo === 'otro-proveedor'
        ? 'Esa factura es de otro proveedor: la nota de crédito tiene que ser del mismo que te facturó.'
        : motivo === 'anulada'
          ? 'Esa factura está anulada: no hay deuda que rebajar. Revisa si la nota corresponde a otra factura.'
          : motivo === 'es-nota'
            ? 'Una nota de crédito corrige una factura, no otra nota. Elige la factura.'
            : 'No encontramos la factura que corrige esta nota de crédito. Elígela de la lista de ese proveedor.',
    );
  }
}


// ---------- Facturas por foto ----------

export class QrDeFotosNoExisteException extends ErrorDeCompras {
  readonly code = 'QR_DE_FOTOS_NO_EXISTE';

  constructor() {
    super('Este QR ya no sirve. Pide el QR nuevo en Compras, en el computador.');
  }
}

export class LectorDeFotosApagadoException extends ErrorDeCompras {
  readonly code = 'LECTOR_DE_FOTOS_APAGADO';

  constructor() {
    super('La lectura de facturas por foto todavía no está encendida.');
  }
}

export class DemasiadasFotosHoyException extends ErrorDeCompras {
  readonly code = 'DEMASIADAS_FOTOS_HOY';

  constructor(tope: number) {
    super(`Hoy ya llegaron ${tope} fotos de facturas. Mañana se pueden mandar más.`);
  }
}

export class ImagenDeFacturaInvalidaException extends ErrorDeCompras {
  readonly code = 'IMAGEN_DE_FACTURA_INVALIDA';

  constructor(motivo: string) {
    super(`La foto no se pudo recibir: ${motivo}.`);
  }
}

export class FotoDeFacturaNoEncontradaException extends ErrorDeCompras {
  readonly code = 'FOTO_DE_FACTURA_NO_ENCONTRADA';

  constructor() {
    super('Esa foto ya no está en la bandeja.');
  }
}

/** Por qué una foto no se vuelve a leer: ya se leyó, se está leyendo, o ya se intentó todas las veces. */
const POR_QUE_NO_SE_VUELVE_A_LEER = {
  no_fallo: 'Esa foto ya se leyó. Si algo quedó mal, corrígelo al revisarla o saca otra foto.',
  leyendo: 'Esa foto se está leyendo ahora. Espera a que termine.',
  tope: 'Esa foto ya se intentó leer varias veces y no resultó. Saca otra con más luz, o carga la factura a mano.',
} as const;

export class FotoDeFacturaNoSeVuelveALeerException extends ErrorDeCompras {
  readonly code = 'FOTO_DE_FACTURA_NO_SE_VUELVE_A_LEER';

  constructor(readonly motivo: keyof typeof POR_QUE_NO_SE_VUELVE_A_LEER) {
    super(POR_QUE_NO_SE_VUELVE_A_LEER[motivo]);
  }
}

export class FotoDeFacturaNoEstaListaException extends ErrorDeCompras {
  readonly code = 'FOTO_DE_FACTURA_NO_ESTA_LISTA';

  constructor() {
    super('Esa foto todavía no se puede revisar: no está leída o hay que sacar otra.');
  }
}

/**
 * LA CLAVE DEL INTENTO YA ES DE OTRA COMPRA (revisión del 28-11-2026). La
 * pantalla manda la misma clave en cada reintento de UNA compra; si llega con
 * otro proveedor u otro total, se quedó con una clave vieja, y contestar con la
 * compra anterior dejaría esta sin cargar. O la compra de ese intento ya se
 * cargó y alguien la anuló: contestar que quedó cargada sería mentir.
 */
export class ClaveDeCompraUsadaException extends ErrorDeCompras {
  readonly code = 'CLAVE_DE_COMPRA_USADA';

  constructor(readonly motivo: 'otra-compra' | 'anulada') {
    super(
      motivo === 'anulada'
        ? 'Esa compra ya se había cargado y después se anuló. Si la necesitas, cárgala de nuevo desde el principio.'
        : 'Esa clave ya se usó para otra compra. Cierra esta ventana y vuelve a cargar la compra.',
    );
  }
}
