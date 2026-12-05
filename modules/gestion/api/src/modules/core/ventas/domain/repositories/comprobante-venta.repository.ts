import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVenta } from '../entities/comprobante-venta.entity';
import { TipoDocumentoVenta } from '../value-objects/tipo-documento-venta.vo';
import { DocumentoVentaRepository } from './documento-venta.repository';
import { FiltroComprobantes, PaginaComprobantes } from './filtro-comprobantes';

export abstract class ComprobanteVentaRepository extends DocumentoVentaRepository<ComprobanteVenta> {
  /**
   * Una ventana del historial, nunca el historial entero: sin filtro se
   * devuelven las más recientes hasta `LIMITE_POR_DEFECTO`. `total` dice cuántas
   * hay en realidad, para que quien pagina sepa si quedan más.
   */
  abstract listar(filtro?: FiltroComprobantes): Promise<PaginaComprobantes<ComprobanteVenta>>;
  abstract proximoCorrelativo(tipoDocumento: TipoDocumentoVenta): Promise<number>;

  /**
   * Guarda una venta NUEVA marcándola con el intento de cobro que la originó.
   *
   * Devuelve la venta que quedó guardada, que puede NO ser la que se pasó: si
   * ya había una con esa misma clave (el cajero apretó Cobrar dos veces porque
   * la primera respuesta se perdió), devuelve aquella y descarta esta. Así el
   * reintento termina en la misma venta en vez de crear una segunda con los
   * mismos productos.
   *
   * La clave es un dato de la solicitud, no del negocio: por eso viaja por
   * parámetro y no dentro del agregado.
   */
  abstract guardarNuevoConClave(
    comprobante: ComprobanteVenta,
    claveIdempotencia: string,
  ): Promise<ComprobanteVenta>;

  /**
   * La venta que ya quedó guardada con esa clave de intento de cobro, o `null`.
   * Sirve para reconocer el reintento ANTES de volver a juzgar la venta: lo
   * que ya entró no se vuelve a revisar con las reglas de ahora.
   */
  abstract buscarPorClave(claveIdempotencia: string): Promise<ComprobanteVenta | null>;

  /**
   * Track P2 (post-F5): `proximoNumero()` por sí solo es un `SELECT MAX(numero)+1`
   * sin lock — dos emisiones concurrentes del MISMO tipo de documento pueden leer
   * el mismo máximo y terminar con el mismo correlativo. Este método encapsula
   * leer-el-máximo + `emitir` + guardar en una sola sección crítica bloqueada por
   * `tenantId`+`tipoDocumento` (el adapter TypeORM usa un advisory lock
   * transaccional de Postgres, mismo patrón que `NotaCreditoRepository.emitirConTope`
   * de Track F5). Boletas y facturas tienen secuencias separadas (RN-08), por eso
   * el lock se parametriza también por tipo, no solo por tenant.
   *
   * `documentoId` existe para que EMITIR SEA IDEMPOTENTE (P5): el documento se
   * RELEE dentro del candado, y si ya tiene correlativo se devuelve tal cual,
   * sin tomar otro número ni reescribir la fila. Sin esa relectura, dos POST de
   * emitir sobre la MISMA venta —el cajero aprieta Cobrar, el wifi se cuelga,
   * aprieta de nuevo— se cruzaban en los `await` del mismo proceso: la primera
   * escribía el N° 100, la segunda releía el máximo (100), tomaba el 101 y
   * PISABA la fila. El ticket impreso decía 100 y el 100 dejaba de existir en
   * la base: un hueco en el libro de ventas que después hay que explicar. La
   * guarda de estado del dominio no ayudaba porque se evaluaba sobre la copia
   * vieja en memoria, que todavía decía 'borrador'.
   */
  abstract emitirConCorrelativo(
    tipoDocumento: TipoDocumentoVenta,
    documentoId: UniqueEntityId,
    emitir: (proximoCorrelativo: number) => ComprobanteVenta,
  ): Promise<ComprobanteVenta>;
}
